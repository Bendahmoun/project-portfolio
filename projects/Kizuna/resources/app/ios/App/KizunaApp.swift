import SwiftUI
import UIKit
import AVKit
import Photos

@MainActor final class AppDelegate: NSObject, UIApplicationDelegate {
    static let downloader = Downloader()
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                     completionHandler: @escaping () -> Void) {
        Self.downloader.background(identifier, completion: completionHandler)
    }
}

@main struct KizunaApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var delegate
    var body: some Scene { WindowGroup { ContentView(model: AppDelegate.downloader) } }
}

private struct SharedItem: Identifiable {
    let id = UUID()
    var url: URL
    var export = false
    var play = false
}

struct ContentView: View {
    @ObservedObject var model: Downloader
    @Environment(\.scenePhase) private var scenePhase
    @State private var state = SharedState()
    @State private var host = "", link = "", search = "", message = ""
    @State private var qualities: [Quality] = []
    @State private var selected: Detection?
    @State private var sheet: SharedItem?
    @State private var busy = false
    @State private var autoSeen = Set<String>()
    private let store = SharedStore()
    private let gold = Color(red: 0.89, green: 0.78, blue: 0.55)
    private let timer = Timer.publish(every: 2, on: .main, in: .common).autoconnect()

    var body: some View {
        TabView {
            detectionTab.tabItem { Label("Detected", systemImage: "play.rectangle") }
            downloadsTab.tabItem { Label("Downloads", systemImage: "arrow.down.circle") }
            libraryTab.tabItem { Label("Library", systemImage: "rectangle.stack") }
            websitesTab.tabItem { Label("Websites", systemImage: "globe") }
        }
        .tint(gold).preferredColorScheme(.dark)
        .alert("Kizuna", isPresented: Binding(get: { !message.isEmpty }, set: { if !$0 { message = "" } })) {
            Button("OK") { message = "" }
        } message: { Text(message) }
        .confirmationDialog("Choose video quality", isPresented: Binding(
            get: { !qualities.isEmpty }, set: { if !$0 { qualities = [] } }), titleVisibility: .visible) {
            ForEach(qualities) { quality in
                Button(quality.label) {
                    qualities = []
                    Task {
                        do {
                            try await model.start(url: quality.url,
                                pageURL: selected?.pageURL ?? quality.url.absoluteString,
                                title: selected?.title ?? quality.url.lastPathComponent)
                        } catch { message = error.localizedDescription }
                    }
                }
            }
            Button("Cancel", role: .cancel) { qualities = [] }
        }
        .sheet(item: $sheet) { item in
            if item.play { VideoPlayer(player: AVPlayer(url: item.url)) }
            else if item.export { FileExport(url: item.url) }
            else { NativeShare(url: item.url) }
        }
        .onAppear { refresh() }
        .onReceive(timer) { _ in if scenePhase == .active { refresh() } }
        .onReceive(model.$persistenceError) { error in if let error { message = error } }
        .onChange(of: scenePhase) { phase in if phase == .active { refresh() } }
    }

    private var detectionTab: some View {
        NavigationStack {
            List {
                Section {
                    Text("Find it. Keep it. Take it with you.").font(.title2).fontDesign(.serif)
                    TextField("Public HTTPS video URL", text: $link)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Choose quality") { Task { await prepare(link, nil) } }.disabled(busy)
                }
                Section("Detected videos") {
                    if state.detections.isEmpty {
                        Text("Enable a website, allow Kizuna in Safari, then play a video.").foregroundStyle(.secondary)
                    }
                    ForEach(state.detections.reversed()) { video in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(video.title).font(.headline)
                            Text("\(video.kind) · \(URL(string: video.pageURL)?.host ?? "Website")")
                                .font(.caption).foregroundStyle(.secondary)
                            Button("Choose quality & download") { Task { await prepare(video.mediaURL, video) } }
                                .disabled(busy)
                        }
                    }
                    Button("Clear detections") {
                        do { state = try store.update { $0.detections = [] } }
                        catch { message = error.localizedDescription }
                    }
                }
            }.navigationTitle("Kizuna 絆")
        }
    }

    private var downloadsTab: some View {
        NavigationStack {
            List {
                ForEach(model.jobs.filter { $0.state != "complete" }) { job in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(job.title).font(.headline)
                        ProgressView(value: job.progress)
                        Text(job.error ?? job.state).font(.caption)
                        HStack {
                            if job.state == "downloading" { Button("Pause") { model.pause(job) } }
                            else if job.state == "paused" || job.state == "attention" {
                                Button("Resume / retry") { model.resume(job) }
                            }
                            if job.state != "cancelled" { Button("Cancel", role: .destructive) { model.cancel(job) } }
                        }.buttonStyle(.bordered)
                    }
                }
            }.navigationTitle("Downloads")
        }
    }

    private var libraryTab: some View {
        NavigationStack {
            List {
                ForEach(model.jobs.filter {
                    $0.state == "complete" && (search.isEmpty || $0.title.localizedCaseInsensitiveContains(search)
                        || $0.pageURL.localizedCaseInsensitiveContains(search))
                }) { job in
                    VStack(alignment: .leading, spacing: 10) {
                        Text(job.title).font(.headline)
                        if let url = model.url(job), FileManager.default.fileExists(atPath: url.path) {
                            Button("Play") { sheet = SharedItem(url: url, play: true) }
                            Menu("Share & save") {
                                Button("Share video / offline package") { sheet = SharedItem(url: url) }
                                Button("Save a copy to Files") { sheet = SharedItem(url: url, export: true) }
                                if !job.hls { Button("Save video to Photos") { Task { await photos(url) } } }
                                if let original = URL(string: job.pageURL) { ShareLink("Share original link", item: original) }
                            }
                            if job.hls {
                                Text("HLS is an offline package. Share the original link for the widest compatibility. Photos export requires a compatible video file.")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        } else {
                            Text("Saved file unavailable.").foregroundStyle(.secondary)
                            if let original = URL(string: job.pageURL) { ShareLink("Share original link", item: original) }
                        }
                    }
                }
            }.searchable(text: $search).navigationTitle("Library")
        }
    }

    private var websitesTab: some View {
        NavigationStack {
            Form {
                Section("Website permissions") {
                    Text("Only exact hostnames you enable are monitored. Automatic downloads start when Kizuna is open; Safari cannot keep the app running.")
                    TextField("www.example.com", text: $host).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Add website") { addSite() }
                    ForEach(state.sites) { site in
                        VStack(alignment: .leading) {
                            Text(site.host).font(.headline)
                            Toggle("Monitor", isOn: ruleBinding(site.host, auto: false))
                            Toggle("Automatically download public videos", isOn: ruleBinding(site.host, auto: true))
                                .disabled(!site.monitor)
                            Button("Remove website", role: .destructive) {
                                state.sites.removeAll { $0.host == site.host }; saveSites()
                            }
                        }
                    }
                }
                Section("Download preferences") {
                    Picker("Maximum automatic quality", selection: $state.quality) {
                        Text("Best available").tag(0); Text("1080p").tag(1080)
                        Text("720p").tag(720); Text("480p").tag(480)
                    }.onChange(of: state.quality) { _ in saveSites() }
                    Text("Completed files appear in Files → On My iPhone → Kizuna. Background transfers are scheduled by iOS. Force quitting may stop them. No login cookies or DRM keys are imported.")
                }
            }.navigationTitle("Websites")
        }
    }

    private func ruleBinding(_ host: String, auto: Bool) -> Binding<Bool> {
        Binding(get: {
            guard let site = state.sites.first(where: { $0.host == host }) else { return false }
            return auto ? site.auto : site.monitor
        }, set: { value in
            guard let i = state.sites.firstIndex(where: { $0.host == host }) else { return }
            if auto { state.sites[i].auto = value && state.sites[i].monitor }
            else { state.sites[i].monitor = value; if !value { state.sites[i].auto = false } }
            saveSites()
        })
    }

    private func prepare(_ raw: String, _ video: Detection?) async {
        busy = true; defer { busy = false }
        do { let result = try await model.qualities(raw); selected = video; qualities = result }
        catch { message = error.localizedDescription }
    }

    private func refresh() {
        do {
            state = try store.read()
            for video in state.detections where Date().timeIntervalSince(video.observedAt) < 300 {
                guard state.sites.contains(where: { $0.host == URL(string: video.pageURL)?.host && $0.auto && $0.monitor }),
                      autoSeen.insert(video.id).inserted else { continue }
                Task {
                    do {
                        let choices = try await model.qualities(video.mediaURL)
                        guard let quality = choices.first(where: { state.quality == 0 || $0.height <= state.quality }) ?? choices.last else { return }
                        try await model.start(url: quality.url, pageURL: video.pageURL, title: video.title, automatic: true)
                    } catch { message = "Automatic download: " + error.localizedDescription }
                }
            }
        } catch { message = error.localizedDescription }
    }

    private func addSite() {
        do {
            let url = try publicURL(host.contains("://") ? host : "https://" + host)
            guard url.path.isEmpty || url.path == "/", url.query == nil, let name = url.host?.lowercased(),
                  !state.sites.contains(where: { $0.host == name }), state.sites.count < 100 else {
                throw KizunaError.message("Enter a new exact hostname, without a page path.")
            }
            state.sites.append(SiteRule(host: name)); saveSites(); host = ""
        } catch { message = error.localizedDescription }
    }

    private func saveSites() {
        do {
            let sites = state.sites, quality = state.quality
            state = try store.update {
                $0.sites = sites; $0.quality = quality
                $0.detections.removeAll { video in !sites.contains { $0.host == URL(string: video.pageURL)?.host && $0.monitor } }
            }
        } catch { message = error.localizedDescription }
    }

    private func photos(_ url: URL) async {
        guard UIVideoAtPathIsCompatibleWithSavedPhotosAlbum(url.path) else {
            message = "This video format cannot be saved to Photos. Save a copy to Files instead."; return
        }
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized else { message = "Photos permission was not granted. You can still use Files."; return }
        do {
            try await PHPhotoLibrary.shared().performChanges { PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url) }
            message = "Saved to Photos."
        } catch { message = error.localizedDescription }
    }
}

private struct NativeShare: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
private struct FileExport: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        UIDocumentPickerViewController(forExporting: [url], asCopy: true)
    }
    func updateUIViewController(_ controller: UIDocumentPickerViewController, context: Context) {}
}
