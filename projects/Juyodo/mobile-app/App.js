import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { createApi } from "./src/api.js";
import {
  isPrivateNetworkHost,
  normalizeServerUrl,
} from "./src/utils/connection.js";

const SETTINGS_KEY = "ayoub-os-connection-v1";
const colors = {
  bg: "#08111f",
  panel: "#102039",
  panel2: "#152a48",
  line: "#294363",
  text: "#f1f7ff",
  muted: "#9fb4cd",
  blue: "#70b9ff",
  blueStrong: "#318fe8",
  green: "#68d39f",
  red: "#ff8c9a",
};

function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  compact = false,
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.buttonSecondary,
        compact && styles.buttonCompact,
        (pressed || disabled) && styles.buttonDim,
      ]}
    >
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}
function Empty({ children }) {
  return <Text style={styles.empty}>{children}</Text>;
}
function Label({ children }) {
  return <Text style={styles.label}>{children}</Text>;
}

function TodayScreen({ api, refreshKey }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = async () => {
    try {
      setError("");
      setData(await api.today());
    } catch (caught) {
      setError(caught.message);
    }
  };
  useEffect(() => {
    load();
  }, [api, refreshKey]);
  if (error)
    return (
      <Card>
        <Text style={styles.error}>{error}</Text>
        <Button title="Try again" onPress={load} />
      </Card>
    );
  if (!data) return <ActivityIndicator color={colors.blue} size="large" />;
  const first = data.tasks[0];
  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Card style={styles.hero}>
        <Text style={styles.eyebrow}>GENTLE FOCUS</Text>
        <Text style={styles.heroTitle}>
          {first?.title ?? "Choose one meaningful next step."}
        </Text>
        <Text style={styles.muted}>
          {first?.notes || "You do not need to solve everything today."}
        </Text>
      </Card>
      <View style={styles.stats}>
        <Card style={styles.stat}>
          <Text style={styles.statValue}>{data.tasks.length}</Text>
          <Text style={styles.muted}>Open tasks</Text>
        </Card>
        <Card style={styles.stat}>
          <Text style={styles.statValue}>{data.learningMinutesThisWeek}m</Text>
          <Text style={styles.muted}>Learning</Text>
        </Card>
      </View>
      <Text style={styles.sectionTitle}>Tasks</Text>
      {data.tasks.length ? (
        data.tasks.map((task) => (
          <Card key={task.id} style={styles.item}>
            <View style={styles.itemText}>
              <Text style={styles.itemTitle}>
                #{task.id} {task.title}
              </Text>
              <Text style={styles.muted}>
                {task.due_date ? `Due ${task.due_date}` : task.priority}
              </Text>
            </View>
            <Button
              compact
              title="Done"
              onPress={async () => {
                await api.completeTask(task.id);
                load();
              }}
            />
          </Card>
        ))
      ) : (
        <Empty>No open tasks.</Empty>
      )}
      <Text style={styles.sectionTitle}>Habits</Text>
      {data.habits.length ? (
        data.habits.map((habit) => (
          <Card key={habit.id} style={styles.item}>
            <View style={styles.itemText}>
              <Text style={styles.itemTitle}>{habit.name}</Text>
              <Text style={styles.muted}>
                {habit.logs.length} recent check-ins
              </Text>
            </View>
            <Button
              compact
              title="Check"
              onPress={async () => {
                await api.checkHabit(habit.id);
                load();
              }}
            />
          </Card>
        ))
      ) : (
        <Empty>No habits yet.</Empty>
      )}
    </ScrollView>
  );
}

function CaptureScreen({ api, onSaved }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState("task");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!text.trim()) return;
    try {
      setBusy(true);
      await api.capture({ text, kind });
      setText("");
      onSaved();
      Alert.alert("Saved", `Your ${kind} was saved on the laptop.`);
    } catch (error) {
      Alert.alert("Could not save", error.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.fill}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <Card>
          <Text style={styles.eyebrow}>QUICK CAPTURE</Text>
          <Text style={styles.cardTitle}>Get it out of your head</Text>
          <Label>Type</Label>
          <View style={styles.segment}>
            {["task", "idea", "note"].map((value) => (
              <Pressable
                key={value}
                onPress={() => setKind(value)}
                style={[
                  styles.segmentItem,
                  kind === value && styles.segmentActive,
                ]}
              >
                <Text style={styles.segmentText}>{value}</Text>
              </Pressable>
            ))}
          </View>
          <Label>What do you want to remember?</Label>
          <TextInput
            multiline
            value={text}
            onChangeText={setText}
            placeholder="A task, thought, or idea..."
            placeholderTextColor={colors.muted}
            style={[styles.input, styles.bigInput]}
          />
          <Button
            disabled={busy}
            title={busy ? "Saving..." : "Save on laptop"}
            onPress={save}
          />
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function AssistantScreen({ api }) {
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "What would you like to think through? I will be helpful and gentle.",
    },
  ]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    setMessages((current) => [...current, { role: "user", text: message }]);
    setText("");
    setBusy(true);
    try {
      const result = await api.ask(message);
      setMessages((current) => [
        ...current,
        { role: "assistant", text: result.answer, urgent: result.urgent },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: `I could not reach the laptop: ${error.message}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.fill}
    >
      <View style={styles.fill}>
        <ScrollView contentContainerStyle={styles.chat}>
          {messages.map((message, index) => (
            <View
              key={index}
              style={[
                styles.message,
                message.role === "user"
                  ? styles.userMessage
                  : styles.assistantMessage,
                message.urgent && styles.urgent,
              ]}
            >
              <Text style={styles.messageText}>{message.text}</Text>
            </View>
          ))}
          {busy && <ActivityIndicator color={colors.blue} />}
        </ScrollView>
        <View style={styles.composer}>
          <TextInput
            multiline
            value={text}
            onChangeText={setText}
            placeholder="Ask privately on your network..."
            placeholderTextColor={colors.muted}
            style={[styles.input, styles.composerInput]}
          />
          <Button title="Send" onPress={send} disabled={busy} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function CheckInScreen({ api }) {
  const [mood, setMood] = useState("3");
  const [energy, setEnergy] = useState("3");
  const [stress, setStress] = useState("3");
  const [sleep, setSleep] = useState("");
  const [note, setNote] = useState("");
  const save = async () => {
    try {
      await api.wellbeing({
        mood: Number(mood),
        energy: Number(energy),
        stress: Number(stress),
        sleepHours: sleep,
        note,
      });
      setNote("");
      Alert.alert("Saved", "Your check-in is stored on the laptop.");
    } catch (error) {
      Alert.alert("Could not save", error.message);
    }
  };
  const scale = (title, value, setter) => (
    <View>
      <Label>
        {title}: {value}/5
      </Label>
      <View style={styles.segment}>
        {[1, 2, 3, 4, 5].map((number) => (
          <Pressable
            key={number}
            onPress={() => setter(String(number))}
            style={[
              styles.segmentItem,
              value === String(number) && styles.segmentActive,
            ]}
          >
            <Text style={styles.segmentText}>{number}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Card>
        <Text style={styles.eyebrow}>HONEST, NOT PERFECT</Text>
        <Text style={styles.cardTitle}>How are you today?</Text>
        {scale("Mood", mood, setMood)}
        {scale("Energy", energy, setEnergy)}
        {scale("Stress", stress, setStress)}
        <Label>Sleep hours</Label>
        <TextInput
          keyboardType="decimal-pad"
          value={sleep}
          onChangeText={setSleep}
          placeholder="Optional"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <Label>One short note</Label>
        <TextInput
          multiline
          value={note}
          onChangeText={setNote}
          placeholder="What affected today?"
          placeholderTextColor={colors.muted}
          style={[styles.input, styles.bigInput]}
        />
        <Button title="Save check-in" onPress={save} />
      </Card>
    </ScrollView>
  );
}

function SettingsScreen({ settings, onSave }) {
  const [serverUrl, setServerUrl] = useState(settings.serverUrl);
  const [token, setToken] = useState(settings.token);
  const [status, setStatus] = useState("");
  const save = async () => {
    try {
      const clean = normalizeServerUrl(serverUrl);
      if (!isPrivateNetworkHost(clean))
        Alert.alert(
          "Privacy warning",
          "This does not look like a private-network address. Your design is intended for local Wi-Fi only.",
        );
      await onSave({ serverUrl: clean, token: token.trim() });
      setStatus("Saved. Test the connection from Today.");
    } catch (error) {
      Alert.alert("Invalid settings", error.message);
    }
  };
  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Card>
        <Text style={styles.eyebrow}>LOCAL CONNECTION</Text>
        <Text style={styles.cardTitle}>Your laptop is the home</Text>
        <Text style={styles.muted}>Example: http://192.168.1.20:8787</Text>
        <Label>Laptop server URL</Label>
        <TextInput
          autoCapitalize="none"
          value={serverUrl}
          onChangeText={setServerUrl}
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <Label>Private mobile token</Label>
        <TextInput
          autoCapitalize="none"
          secureTextEntry
          value={token}
          onChangeText={setToken}
          style={styles.input}
        />
        <Button title="Save connection" onPress={save} />
        {!!status && <Text style={styles.success}>{status}</Text>}
        <Text style={styles.warning}>
          Use only trusted private Wi-Fi. The token and URL are the only Ayoub
          OS settings stored on this phone.
        </Text>
      </Card>
    </ScrollView>
  );
}

export default function App() {
  const [tab, setTab] = useState("today");
  const [settings, setSettings] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    AsyncStorage.getItem(SETTINGS_KEY)
      .then((value) =>
        setSettings(
          value
            ? JSON.parse(value)
            : { serverUrl: "http://192.168.1.20:8787", token: "" },
        ),
      )
      .catch(() =>
        setSettings({ serverUrl: "http://192.168.1.20:8787", token: "" }),
      );
  }, []);
  const api = useMemo(
    () => (settings ? createApi(settings) : null),
    [settings],
  );
  const saveSettings = async (next) => {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    setSettings(next);
    setRefreshKey((value) => value + 1);
  };
  if (!settings || !api)
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.blue} size="large" />
      </SafeAreaView>
    );
  const screens = {
    today: <TodayScreen api={api} refreshKey={refreshKey} />,
    capture: (
      <CaptureScreen
        api={api}
        onSaved={() => setRefreshKey((value) => value + 1)}
      />
    ),
    checkin: <CheckInScreen api={api} />,
    assistant: <AssistantScreen api={api} />,
    settings: <SettingsScreen settings={settings} onSave={saveSettings} />,
  };
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>Ayoub OS</Text>
          <Text style={styles.muted}>Private personal companion</Text>
        </View>
        <View style={styles.localDot} />
      </View>
      <View style={styles.fill}>{screens[tab]}</View>
      <View style={styles.nav}>
        {[
          ["today", "Today"],
          ["capture", "Capture"],
          ["checkin", "Check in"],
          ["assistant", "AI"],
          ["settings", "Settings"],
        ].map(([value, label]) => (
          <Pressable
            key={value}
            onPress={() => setTab(value)}
            style={styles.navItem}
          >
            <Text style={[styles.navText, tab === value && styles.navActive]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  fill: { flex: 1 },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  brand: { color: colors.text, fontWeight: "900", fontSize: 22 },
  localDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.green,
  },
  scroll: { padding: 16, gap: 12, paddingBottom: 30 },
  card: {
    backgroundColor: colors.panel,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  hero: { backgroundColor: colors.panel2, paddingVertical: 24 },
  eyebrow: {
    color: colors.blue,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  heroTitle: {
    color: colors.text,
    fontSize: 27,
    fontWeight: "900",
    lineHeight: 33,
  },
  cardTitle: { color: colors.text, fontSize: 22, fontWeight: "800" },
  sectionTitle: {
    color: colors.text,
    fontSize: 19,
    fontWeight: "800",
    marginTop: 8,
  },
  muted: { color: colors.muted, fontSize: 13 },
  stats: { flexDirection: "row", gap: 12 },
  stat: { flex: 1 },
  statValue: { color: colors.text, fontSize: 24, fontWeight: "900" },
  item: { flexDirection: "row", alignItems: "center" },
  itemText: { flex: 1, gap: 3 },
  itemTitle: { color: colors.text, fontWeight: "750", fontSize: 15 },
  empty: {
    color: colors.muted,
    textAlign: "center",
    padding: 18,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.line,
    borderRadius: 14,
  },
  button: {
    backgroundColor: colors.blueStrong,
    minHeight: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  buttonSecondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.line,
  },
  buttonCompact: { minHeight: 38, paddingHorizontal: 12 },
  buttonDim: { opacity: 0.55 },
  buttonText: { color: "white", fontWeight: "800" },
  label: { color: "#cad9ea", fontWeight: "700", fontSize: 13, marginTop: 5 },
  input: {
    color: colors.text,
    backgroundColor: "#091525",
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 13,
    minHeight: 48,
  },
  bigInput: { minHeight: 130, textAlignVertical: "top" },
  segment: {
    flexDirection: "row",
    backgroundColor: "#091525",
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.line,
  },
  segmentItem: { flex: 1, padding: 11, alignItems: "center" },
  segmentActive: { backgroundColor: colors.blueStrong },
  segmentText: {
    color: colors.text,
    textTransform: "capitalize",
    fontWeight: "700",
  },
  chat: { padding: 16, gap: 10 },
  message: { maxWidth: "82%", padding: 13, borderRadius: 15 },
  assistantMessage: { alignSelf: "flex-start", backgroundColor: colors.panel2 },
  userMessage: { alignSelf: "flex-end", backgroundColor: "#18558d" },
  urgent: { borderColor: colors.red, borderWidth: 1 },
  messageText: { color: colors.text, lineHeight: 21 },
  composer: {
    flexDirection: "row",
    gap: 8,
    padding: 12,
    borderTopColor: colors.line,
    borderTopWidth: 1,
  },
  composerInput: { flex: 1, maxHeight: 110 },
  nav: {
    flexDirection: "row",
    borderTopColor: colors.line,
    borderTopWidth: 1,
    backgroundColor: "#091525",
    paddingBottom: Platform.OS === "android" ? 5 : 0,
  },
  navItem: { flex: 1, paddingVertical: 13, alignItems: "center" },
  navText: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  navActive: { color: colors.blue },
  error: { color: colors.red },
  success: { color: colors.green },
  warning: { color: colors.red, fontSize: 12, lineHeight: 18 },
});
