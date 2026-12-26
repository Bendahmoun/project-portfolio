package app.musubi.companion;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.content.Intent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private final int ink=Color.rgb(51,44,63),muted=Color.rgb(112,102,121),accent=Color.rgb(112,80,141),paper=Color.rgb(253,251,255),background=Color.rgb(245,242,248);
    private LinearLayout content;
    private LinearLayout remoteFolders;
    private TextView status,reply;
    private EditText message;
    private JSONObject connection;
    private String tab="files",lastReply="",draft="";
    private boolean busy=false;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private SecureConnection storage;
    private Uri tree,currentFolder;
    private int generation=0;
    private QrScanner scanner;
    private boolean resetScanner=false;

    @Override public void onCreate(Bundle state){super.onCreate(state);getWindow().setStatusBarColor(background);getWindow().setNavigationBarColor(background);getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);storage=new SecureConnection(this);
        worker.execute(()->{try{JSONObject saved=storage.load();runOnUiThread(()->{connection=saved;render();handleLink(getIntent());});}catch(Exception error){runOnUiThread(()->{render();say("Your saved pairing could not be unlocked. Pair again from your PC.");});}});
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);handleLink(intent);}
    @Override protected void onDestroy(){scannerStop();worker.shutdownNow();super.onDestroy();}
    @Override protected void onPause(){if(message!=null)draft=message.getText().toString();if(scanner!=null)resetScanner=true;scannerStop();super.onPause();}
    @Override protected void onResume(){super.onResume();if(resetScanner){resetScanner=false;render();}}
    private void scannerStop(){if(scanner!=null){scanner.stop();scanner=null;}}
    private boolean networkAllowed(){
        if(android.os.Build.VERSION.SDK_INT>=37&&checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK")!=android.content.pm.PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{"android.permission.ACCESS_LOCAL_NETWORK"},37);say("Allow local network access, then try again.");return false;}
        android.net.ConnectivityManager manager=(android.net.ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);android.net.NetworkCapabilities capabilities=manager.getNetworkCapabilities(manager.getActiveNetwork());
        if(capabilities==null||!capabilities.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)){say("Connect this phone to the same Wi-Fi as your PC.");return false;}return true;
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==38&&results.length>0&&results[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)scan();else say("Permission changed. Tap the connection or scan button again when ready.");}
    private void scan(){if(busy){say("Wait for the current request before scanning.");return;}if(checkSelfPermission(android.Manifest.permission.CAMERA)!=android.content.pm.PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{android.Manifest.permission.CAMERA},38);return;}scannerStop();scanner=new QrScanner(this,value->{scannerStop();render();confirmPair(value);});setContentView(scanner.view());}
    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}
    private GradientDrawable rounded(int color){GradientDrawable shape=new GradientDrawable();shape.setColor(color);shape.setCornerRadius(dp(14));return shape;}
    private TextView text(String value,int size){TextView view=new TextView(this);view.setText(value);view.setTextSize(size);view.setTextColor(ink);view.setPadding(0,dp(6),0,dp(8));view.setLineSpacing(dp(3),1);return view;}
    private Button button(String value,Runnable action){Button button=new Button(this);button.setText(value);button.setAllCaps(false);button.setTextColor(accent);button.setTextSize(14);button.setMinHeight(dp(48));button.setBackground(rounded(Color.rgb(238,231,245)));LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.setMargins(0,dp(8),0,dp(4));button.setLayoutParams(params);button.setOnClickListener(v->action.run());return button;}
    private void say(String value){if(status!=null)status.setText(value);}
    private void render(){generation++;if(message!=null)draft=message.getText().toString();message=null;reply=null;remoteFolders=null;
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(background);scroll.setOnApplyWindowInsetsListener((view,insets)->{view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets;});content=new LinearLayout(this);content.setOrientation(LinearLayout.VERTICAL);content.setPadding(dp(24),dp(24),dp(24),dp(28));scroll.addView(content);setContentView(scroll);scroll.requestApplyInsets();
        TextView brand=text("結び  musubi",30);brand.setTypeface(Typeface.SERIF);brand.setTextColor(accent);content.addView(brand);TextView caption=text("Your devices, together.",14);caption.setTextColor(muted);content.addView(caption);
        LinearLayout nav=new LinearLayout(this);nav.setOrientation(LinearLayout.HORIZONTAL);Button files=button("Files",()->{tab="files";render();});Button ai=button("Juyodo",()->{tab="ai";render();});LinearLayout.LayoutParams navParams=new LinearLayout.LayoutParams(0,-2,1);navParams.setMargins(dp(3),dp(12),dp(3),dp(16));files.setLayoutParams(navParams);ai.setLayoutParams(new LinearLayout.LayoutParams(navParams));nav.addView(files);nav.addView(ai);content.addView(nav);
        status=text(connection==null?"Not paired with a PC yet.":"Paired PC · "+connection.optString("host")+". Tap Refresh to check.",13);status.setTextColor(muted);content.addView(status);
        content.addView(button(connection==null?"Connect my PC":"Pair a different PC",this::pairDialog));content.addView(button("Scan PC pairing QR",this::scan));
        if(connection!=null){content.addView(button("Refresh connection",this::refresh));content.addView(button("Forget this PC on this phone",()->new AlertDialog.Builder(this).setTitle("Forget this PC?").setMessage("This removes the phone credential here. For full revocation, remove this phone in Musubi on the PC too. Synced files stay in place.").setPositiveButton("Forget",(d,w)->{storage.clear();connection=null;lastReply="";draft="";render();}).setNegativeButton("Keep",null).show()));}
        if(tab.equals("files"))files();else chat();
    }
    private void files(){content.addView(text("Your chosen files",24));content.addView(text("Syncthing-Fork handles file syncing and background permissions. Musubi opens its controls and lets you browse a folder you choose.",14));content.addView(button("Open file sync controls",this::openSync));content.addView(button("Choose a local folder to browse",()->{Intent choose=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);choose.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);startActivityForResult(choose,42);}));
        String saved=getPreferences(MODE_PRIVATE).getString("folder",null);if(saved!=null){tree=Uri.parse(saved);currentFolder=DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));content.addView(button("Browse my selected folder",()->browse(currentFolder)));}
        remoteFolders=new LinearLayout(this);remoteFolders.setOrientation(LinearLayout.VERTICAL);content.addView(remoteFolders);content.addView(text("Changes sync while both devices are reachable and the file engine is allowed to run. Keep Wi-Fi enabled; use its schedule or charging-only setting for large media transfers.",13));content.addView(button("About Musubi & licenses",this::licenses));
    }
    private void licenses(){try{java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream();try(java.io.InputStream input=getAssets().open("ZXING-LICENSE.txt")){byte[] part=new byte[4096];int count;while((count=input.read(part))!=-1)bytes.write(part,0,count);}ScrollView scroll=new ScrollView(this);TextView terms=text("Musubi 結び v0.4\nOriginal Android companion. QR decoding uses ZXing core 3.5.3, Apache License 2.0.\n\n"+bytes.toString("UTF-8"),13);terms.setPadding(dp(20),dp(12),dp(20),dp(12));terms.setTextIsSelectable(true);scroll.addView(terms);new AlertDialog.Builder(this).setTitle("About & licenses").setView(scroll).setPositiveButton("Close",null).show();}catch(Exception error){say("License text is available with the source package.");}}
    private void openSync(){for(String id:new String[]{"com.github.catfriend1.syncthingfork","com.github.catfriend1.syncthingandroid","com.nutomic.syncthingandroid"}){Intent launch=getPackageManager().getLaunchIntentForPackage(id);if(launch!=null){startActivity(launch);return;}}
        new AlertDialog.Builder(this).setTitle("Set up the sync engine").setMessage("Install the Syncthing-Fork APK already provided with Musubi, then pair its Device IDs on both devices. AI pairing here is a separate permission.").setPositiveButton("OK",null).show();
    }
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==42&&result==RESULT_OK&&data!=null&&data.getData()!=null){try{tree=data.getData();getContentResolver().takePersistableUriPermission(tree,Intent.FLAG_GRANT_READ_URI_PERMISSION);getPreferences(MODE_PRIVATE).edit().putString("folder",tree.toString()).apply();currentFolder=DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));browse(currentFolder);}catch(Exception error){say("This folder provider could not grant access. Choose a normal local folder.");}}}
    private void browse(Uri folder){final int page=++generation;currentFolder=folder;content.removeAllViews();content.addView(text("Your folder",25));content.addView(button("Back to Musubi",this::render));TextView info=text("Reading your selected folder…",13);content.addView(info);
        worker.execute(()->{try{JSONArray entries=new JSONArray();Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,DocumentsContract.getDocumentId(folder));try(Cursor cursor=getContentResolver().query(children,new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID,DocumentsContract.Document.COLUMN_DISPLAY_NAME,DocumentsContract.Document.COLUMN_MIME_TYPE},null,null,null)){if(cursor!=null)while(cursor.moveToNext()&&entries.length()<80)entries.put(new JSONObject().put("id",cursor.getString(0)).put("name",cursor.getString(1)).put("mime",cursor.getString(2)));}
            runOnUiThread(()->{if(page!=generation)return;info.setText(entries.length()==0?"This folder is empty.":"Showing up to 80 entries. Open a subfolder or file.");for(int i=0;i<entries.length();i++){JSONObject item=entries.optJSONObject(i);boolean directory=DocumentsContract.Document.MIME_TYPE_DIR.equals(item.optString("mime"));content.addView(button((directory?"Folder · ":"")+item.optString("name"),()->{Uri document=DocumentsContract.buildDocumentUriUsingTree(tree,item.optString("id"));if(directory)browse(document);else{Intent open=new Intent(Intent.ACTION_VIEW);open.setDataAndType(document,item.optString("mime","application/octet-stream"));open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);try{startActivity(Intent.createChooser(open,"Open file"));}catch(Exception error){info.setText("No app can open this file type.");}}}));}});
        }catch(Exception error){runOnUiThread(()->{if(page==generation)info.setText("Folder access is unavailable. Choose it again from Musubi.");});}});
    }
    private void chat(){content.addView(text("Juyodo, from your phone",24));content.addView(text("Your PC runs the AI. It must be awake with Musubi and Juyodo running. Each paired phone gets its own conversation.",14));
        message=new EditText(this);message.setHint("Ask Juyodo…");message.setText(draft);message.setTextColor(ink);message.setHintTextColor(muted);message.setTextSize(16);message.setMinLines(3);message.setMaxLines(8);message.setGravity(android.view.Gravity.TOP);message.setPadding(dp(14),dp(14),dp(14),dp(14));message.setBackground(rounded(paper));message.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(6000)});content.addView(message);
        content.addView(button("Send to my PC",this::send));content.addView(button("Load my conversation",this::history));reply=text(lastReply.isEmpty()?"Replies appear here. Nothing is sent automatically when you reconnect.":lastReply,16);reply.setTextIsSelectable(true);content.addView(reply);
    }
    private interface Task {String run(JSONObject connection) throws Exception;}
    private void work(Task task,java.util.function.Consumer<String> success){if(connection==null){say("Pair your PC first.");return;}if(!networkAllowed())return;if(busy){say("Wait for the current request.");return;}busy=true;final JSONObject selected=connection;final int page=generation;say("Connecting to your PC…");worker.execute(()->{try{String result=task.run(selected);runOnUiThread(()->{busy=false;if(selected!=connection)return;if(page==generation)success.accept(result);else say("Request finished. Open Juyodo and load your conversation.");});}catch(Exception error){runOnUiThread(()->{busy=false;if(selected!=connection)return;String detail=error instanceof PinnedClient.PcError?((PinnedClient.PcError)error).body:"PC is unreachable or its certificate changed. Check Wi-Fi and both PC apps. Requests are never replayed automatically.";try{detail=new JSONObject(detail).optString("error",detail);}catch(Exception ignored){}say(detail);});}});}
    private String api(JSONObject selected,String route,JSONObject body)throws Exception{return PinnedClient.request(selected.getString("host"),selected.getInt("port"),selected.getString("pin"),route,selected.getString("token"),body==null?null:body.toString());}
    private void refresh(){work(c->api(c,"/v1/status",null),value->{try{JSONObject result=new JSONObject(value);boolean ai=result.getJSONObject("juyodo").optBoolean("available");JSONArray folders=result.getJSONObject("sync").optJSONArray("folders");say("PC connected · Juyodo "+(ai?"ready":"offline")+" · "+(folders==null?0:folders.length())+" PC sync folders.");if(tab.equals("files")&&folders!=null&&remoteFolders!=null){remoteFolders.removeAllViews();for(int i=0;i<folders.length();i++){JSONObject folder=folders.optJSONObject(i);remoteFolders.addView(text(folder.optString("label")+" · "+(folder.optBoolean("paused")?"paused":folder.optString("state"))+" · "+folder.optInt("pendingFiles")+" pending files",13));}}}catch(Exception error){say("PC returned an unreadable status.");}});}
    private void send(){if(message==null)return;final String question=message.getText().toString().trim();if(question.isEmpty()){say("Write a message first.");return;}work(c->api(c,"/v1/chat",new JSONObject().put("message",question).put("requestId",UUID.randomUUID().toString())),value->{try{lastReply=new JSONObject(value).getString("answer");if(reply!=null)reply.setText(lastReply);draft="";if(message!=null)message.setText("");say("Answered by Juyodo on your PC.");}catch(Exception error){say("Could not read the reply. Load your conversation before sending again.");}});}
    private void history(){work(c->api(c,"/v1/history",null),value->{try{JSONArray messages=new JSONObject(value).getJSONArray("messages");StringBuilder out=new StringBuilder();for(int i=0;i<messages.length();i++){JSONObject item=messages.getJSONObject(i);out.append(item.optString("role").equals("user")?"You\n":"Juyodo\n").append(item.optString("content")).append("\n\n");}lastReply=out.length()==0?"No messages in this phone's conversation yet.":out.toString();if(reply!=null)reply.setText(lastReply);say("Conversation loaded from your PC.");}catch(Exception error){say("Could not load the conversation.");}});}
    private void handleLink(Intent intent){if(intent!=null&&Intent.ACTION_VIEW.equals(intent.getAction())&&intent.getData()!=null)confirmPair(intent.getData().toString());}
    private void pairDialog(){LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(24),dp(8),dp(24),dp(8));EditText link=new EditText(this);link.setHint("Paste the musubi:// pairing link");link.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);link.setMaxLines(4);form.addView(link);form.addView(button("Paste from clipboard",()->{ClipboardManager clipboard=(ClipboardManager)getSystemService(Context.CLIPBOARD_SERVICE);ClipData clip=clipboard.getPrimaryClip();if(clip!=null&&clip.getItemCount()>0)link.setText(clip.getItemAt(0).coerceToText(this));}));new AlertDialog.Builder(this).setTitle("Connect your PC").setMessage("In Musubi on your PC, open Phone & Juyodo, allow phone access, then create a pairing link. Copy that complete link here. It expires in five minutes.").setView(form).setPositiveButton("Review connection",(dialog,which)->confirmPair(link.getText().toString())).setNegativeButton("Cancel",null).show();}
    private void confirmPair(String text){if(busy){say("Wait for the current request before pairing.");return;}if(!networkAllowed())return;try{PairLink link=PairLink.parse(text);EditText name=new EditText(this);name.setText("My Android");name.setPadding(dp(24),dp(10),dp(24),dp(10));name.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(80)});
        new AlertDialog.Builder(this).setTitle("Trust this PC?").setMessage("PC: "+link.host+":"+link.port+"\n\nCertificate SHA-256:\n"+link.pin+"\n\nCompare this with Musubi on your PC. This allows Juyodo chat, its normal permitted tools and context, and PC sync status. File syncing is paired separately.").setView(name).setPositiveButton("Trust PC and pair",(dialog,which)->{busy=true;final String phoneName=name.getText().toString();say("Pairing with your selected PC…");worker.execute(()->{try{JSONObject paired=new JSONObject(PinnedClient.request(link.host,link.port,link.pin,"/v1/pair",null,new JSONObject().put("code",link.code).put("name",phoneName).toString()));JSONObject saved=new JSONObject().put("host",link.host).put("port",link.port).put("pin",link.pin).put("token",paired.getString("token")).put("id",paired.getString("id"));storage.save(saved);runOnUiThread(()->{busy=false;connection=saved;lastReply="";render();say("PC paired. Your credential is protected with Android Keystore.");});}catch(Exception error){runOnUiThread(()->{busy=false;say("Pairing failed or the link expired. Create another link on the PC and compare its fingerprint.");});}});}).setNegativeButton("Cancel",null).show();
        }catch(Exception error){say("Invalid pairing link. Copy the complete link from your PC.");}}
}
