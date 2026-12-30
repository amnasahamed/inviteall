package app.inviteall.mobile;

import android.Manifest;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.graphics.Insets;
import android.hardware.biometrics.*;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import android.os.*;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.ContactsPickerSessionContract;
import android.security.keystore.*;
import android.util.AtomicFile;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

public class MainActivity extends ComponentActivity {
    private WebView web;
    // Shared by a recreated activity, so it loads only after the last save is written.
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService covers = Executors.newFixedThreadPool(2);
    private ConnectivityManager.NetworkCallback planNetwork;
    private boolean paused, authenticating, loaded, buying;
    private Billing billing;
    private String returnedCode;
    private ValueCallback<Uri[]> picker;
    private static long lastRecovery;
    private static final String START="file:///android_asset/index.html";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setDecorFitsSystemWindows(false);
        FrameLayout frame=new FrameLayout(this);
        frame.setOnApplyWindowInsetsListener((v,insets)->{
            Insets pad=insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(pad.left,pad.top,pad.right,pad.bottom);
            return WindowInsets.CONSUMED;
        });
        web=new WebView(this);
        frame.addView(web);
        setContentView(frame);
        WebSettings settings=web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            // Android can stop the web view alone, often to free memory while WhatsApp is open.
            // Start again from the saved data. A second failure at once closes the app.
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail detail){
                long now=SystemClock.elapsedRealtime();
                if(lastRecovery!=0&&now-lastRecovery<10000)return false;
                lastRecovery=now;
                loaded=false;
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> result,FileChooserParams params){
                if(picker!=null)picker.onReceiveValue(null);
                picker=result;
                // Many file apps do not know the type of a backup, so do not filter those.
                String[] types=params.getAcceptTypes();
                boolean image=types.length>0&&types[0].startsWith("image/");
                try{startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image?"image/*":"*/*"),11);}
                catch(ActivityNotFoundException ex){picker=null;result.onReceiveValue(null);}
                return true;
            }
        });
        enableBundledInterface(settings);
        if(state==null)receiveLink(getIntent());
        web.loadUrl(START);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed(){emit("back",null);}
        });
    }
    // Wait for the bundled interface to load before starting Play Billing.
    private Billing billing(){
        if(billing==null)billing=new Billing(this,(action,value)->{
            if("purchase".equals(action))buying=false;
            emit(action,value);
        });
        return billing;
    }
    // Only the packaged UI runs scripts. Navigation and network loads are blocked above.
    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    private void enableBundledInterface(WebSettings settings){
        settings.setJavaScriptEnabled(true);
        web.addJavascriptInterface(new Bridge(),"Invite");
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);receiveLink(intent);}
    // Any app or page can open this link. The interface accepts only a code signed for this phone.
    private void receiveLink(Intent intent){
        Uri uri=intent==null?null:intent.getData();
        if(uri==null||!uri.isHierarchical()||!"app.inviteall.mobile".equals(uri.getScheme()))return;
        if((intent.getFlags()&Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)!=0)return;
        // "signin" asks the interface to start sign-in. "activate" returns with a code.
        String code="signin".equals(uri.getHost())?"signin":"activate".equals(uri.getHost())?uri.getQueryParameter("code"):null;
        if(code==null||code.length()>300)return;
        returnedCode=code;
        deliverCode();
    }
    private void deliverCode(){
        if(!loaded||returnedCode==null)return;
        emit("activation",returnedCode);
        returnedCode=null;
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==11&&picker!=null){
            Uri uri=data==null?null:data.getData();
            boolean chosen=result==RESULT_OK&&uri!=null&&"content".equals(uri.getScheme()),heic=chosen&&isHeic(uri);
            if(heic)worker.execute(()->emit("photo",convertPhoto(uri)));
            picker.onReceiveValue(chosen&&!heic?new Uri[]{uri}:null);
            picker=null;
        }
        if(code==15 && Build.VERSION.SDK_INT>=37){
            Uri uri=data==null?null:data.getData();
            // The picker can prefix the provider authority with the profile ID
            // (for example 0@). Keep that prefix on the URI used for the query.
            if(result!=RESULT_OK)emit("contactsCancelled",null);
            else if(uri==null||!"content".equals(uri.getScheme())||
                    !ContactsPickerSessionContract.AUTHORITY.equals(uri.getHost())||uri.getPort()!=-1||
                    (uri.getUserInfo()!=null&&!uri.getUserInfo().matches("[0-9]+")))emit("pickerFailed",null);
            else worker.execute(()->contacts(uri));
        }
        if(code==13||code==14){
            Uri uri=result==RESULT_OK&&data!=null?data.getData():null;
            worker.execute(()->writeBackup(uri,code==13?"backup":"export"));
        }
    }
    // The web view cannot show HEIC, which many phones use for their own photos.
    private boolean isHeic(Uri uri){
        String type=getContentResolver().getType(uri);
        return type!=null&&(type.startsWith("image/heic")||type.startsWith("image/heif"));
    }
    private String convertPhoto(Uri uri){
        try{
            Bitmap photo=ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(),uri),(decoder,info,source)->{
                float scale=Math.min(1f,1024f/Math.max(info.getSize().getWidth(),info.getSize().getHeight()));
                decoder.setTargetSize(Math.max(1,Math.round(info.getSize().getWidth()*scale)),Math.max(1,Math.round(info.getSize().getHeight()*scale)));
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            });
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            photo.compress(Bitmap.CompressFormat.JPEG,90,out);
            photo.recycle();
            return Base64.getEncoder().encodeToString(out.toByteArray());
        }catch(IOException|RuntimeException e){return null;}
    }
    // A backup is already encrypted. A guest status file is not, but stays in this app's
    // private storage. It waits there because Android can restart the app while the user
    // picks a place for it.
    private File backupFile(){return new File(getCacheDir(),"backup.json");}
    private void startBackup(String name,String text){
        boolean table=name.endsWith(".csv");
        String kind=table?"export":"backup";
        try(FileOutputStream out=new FileOutputStream(backupFile())){out.write(text.getBytes(StandardCharsets.UTF_8));}
        catch(IOException e){backupFile().delete();emit(kind,"failed");return;}
        runOnUiThread(()->{
            try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(table?"text/csv":"application/json").putExtra(Intent.EXTRA_TITLE,name),table?14:13);}
            catch(ActivityNotFoundException e){backupFile().delete();emit(kind,"failed");}
        });
    }
    private void writeBackup(Uri uri,String kind){
        String result="cancelled";
        if(uri!=null){
            try(InputStream in=new FileInputStream(backupFile());OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                byte[] buffer=new byte[65536];
                for(int n;(n=in.read(buffer))>0;)out.write(buffer,0,n);
                out.flush();
                result="saved";
            }catch(Exception e){result="failed";}
            // Do not leave an empty or partial file that looks like a backup.
            if("failed".equals(result))try{android.provider.DocumentsContract.deleteDocument(getContentResolver(),uri);}catch(Exception ignored){}
        }
        backupFile().delete();
        emit(kind,result);
    }
    @Override public void onConfigurationChanged(android.content.res.Configuration configuration){
        super.onConfigurationChanged(configuration);
        boolean dark=configuration.isNightModeActive();
        int bars=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        getWindow().getInsetsController().setSystemBarsAppearance(dark?0:bars,bars);
        getWindow().getDecorView().setBackgroundColor(dark?0xff1b1519:0xfffbf9f5);
    }
    @Override protected void onPause(){
        // Play's payment sheet is part of the app, so it does not lock the guest list.
        if(!authenticating&&!buying){paused=true;emit("background",null);}
        super.onPause();
    }
    @Override protected void onResume(){
        super.onResume();
        buying=false;
        if(paused){paused=false;emit("foreground",null);}
    }
    @Override protected void onDestroy(){
        if(billing!=null)billing.close();
        if(planNetwork!=null)getSystemService(ConnectivityManager.class).unregisterNetworkCallback(planNetwork);
        covers.shutdownNow();
        ((ViewGroup)web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
    private void emit(String action,Object value){
        String js="window.receive && window.receive("+JSONObject.quote(action)+","+encode(value)+")";
        runOnUiThread(()->{if(!isDestroyed()&&START.equals(web.getUrl()))web.evaluateJavascript(js,null);});
    }
    private static String encode(Object obj){
        if(obj==null)return "null";
        if(obj instanceof Boolean || obj instanceof JSONArray || obj instanceof JSONObject)return obj.toString();
        return JSONObject.quote(obj.toString());
    }
    // Only installations with web access need connectivity notifications.
    private void observePlanNetwork(){
        if(planNetwork!=null)return;
        ConnectivityManager manager=getSystemService(ConnectivityManager.class);
        NetworkCapabilities initial=manager.getNetworkCapabilities(manager.getActiveNetwork());
        ConnectivityManager.NetworkCallback listener=new ConnectivityManager.NetworkCallback(){
            private boolean online=initial!=null && initial.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
            @Override public void onLost(Network network){online=false;}
            @Override public void onCapabilitiesChanged(Network network,NetworkCapabilities capabilities){
                boolean valid=capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                if(!online && valid)emit("planOnline",null);
                online=valid;
            }
        };
        try{
            manager.registerDefaultNetworkCallback(listener);
            planNetwork=listener;
        }catch(RuntimeException unavailable){ /* foreground checks still run */ }
    }
    // Never allow an invitation URL, cookies or a redirect to receive a plan.
    private void checkPlan(JSONObject m){
        String nonce=m.optString("nonce"),device=m.optString("device"),code=m.optString("code");
        if(!nonce.matches("[a-f0-9]{32}")||!device.matches("[a-f0-9]{24}")||code.length()>128)return;
        observePlanNetwork();
        covers.execute(()->{
            JSONObject result=new JSONObject();
            HttpsURLConnection conn=null;
            try{
                byte[] body=new JSONObject().put("device",device).put("code",code).put("nonce",nonce)
                    .toString().getBytes(StandardCharsets.UTF_8);
                conn=(HttpsURLConnection)new URL("https://pay.inviteall.app/plan/status").openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(7000);
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type","application/json");
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(body.length);
                try(OutputStream out=conn.getOutputStream()){out.write(body);}
                if(conn.getResponseCode()==200){
                    try(InputStream in=conn.getInputStream()){
                        byte[] data=new byte[2049];
                        int n=0, count;
                        while(n<data.length && (count=in.read(data,n,data.length-n))>0)n+=count;
                        if(n<data.length)result=new JSONObject(new String(data,0,n,StandardCharsets.UTF_8));
                    }
                }
            }catch(IOException|JSONException|RuntimeException unavailable){ /* retry without changing access */ }
            finally{if(conn!=null)conn.disconnect();}
            try{emit("planStatus",result.put("nonce",nonce));}catch(JSONException ignored){}
        });
    }
    private class Bridge{
        @JavascriptInterface public void post(String input){
            try{
                JSONObject m=new JSONObject(input);
                runOnUiThread(()->{
                    if(isDestroyed()||!START.equals(web.getUrl()))return;
                    switch(m.optString("action")){
                        case "linkCover":
                            covers.execute(()->emit("linkCover", LinkCover.fetch(m)));
                            break;
                        case "feedback":
                            int effect;
                            switch(m.optString("kind")){
                                case "success": effect=HapticFeedbackConstants.CONFIRM; break;
                                case "warning": effect=HapticFeedbackConstants.REJECT; break;
                                case "soft": effect=HapticFeedbackConstants.VIRTUAL_KEY; break;
                                default: effect=HapticFeedbackConstants.CLOCK_TICK;
                            }
                            web.performHapticFeedback(effect);
                            break;
                        case "exit":moveTaskToBack(true);break;
                        case "load":
                            // A link can start the app, so hold its code until the saved data is in place.
                            worker.execute(()->{store(null);runOnUiThread(()->{loaded=true;deliverCode();});});
                            break;
                        case "drawn":
                            web.postVisualStateCallback(0,new WebView.VisualStateCallback(){
                                @Override public void onComplete(long id){
                                    if(!isDestroyed() && loaded)reportFullyDrawn();
                                }
                            });
                            break;
                        case "save":worker.execute(()->store(m.optString("json")));break;
                        case "backup":worker.execute(()->startBackup(m.optString("name"),m.optString("text")));break;
                        case "auth":authenticate(m.optBoolean("ar"));break;
                        case "settings":
                            startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));
                            break;
                        case "checkPlan":checkPlan(m);break;
                        case "store":billing().refresh();break;
                        case "buy":
                            buying=true;
                            billing().buy(m.optString("id"),m.optBoolean("again"));
                            break;
                        case "signin":
                            Uri site=Uri.parse(m.optString("url"));
                            if(!"https".equals(site.getScheme())||!"pay.inviteall.app".equals(site.getEncodedAuthority())||!Arrays.asList("/connect","/account").contains(site.getPath())){emit("signinFailed",null);break;}
                            try{startActivity(new Intent(Intent.ACTION_VIEW,site).addCategory(Intent.CATEGORY_BROWSABLE));}
                            catch(RuntimeException e){emit("signinFailed",null);}
                            break;
                        case "copy":
                            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("InviteAll",m.optString("text")));
                            emit("copied",null);
                            break;
                        case "contacts":
                            if(Build.VERSION.SDK_INT>=37){
                                Intent select=new Intent(ContactsPickerSessionContract.ACTION_PICK_CONTACTS)
                                    .putExtra(Intent.EXTRA_USE_SYSTEM_CONTACTS_PICKER,true)
                                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true)
                                    .putStringArrayListExtra(ContactsPickerSessionContract.EXTRA_PICK_CONTACTS_REQUESTED_DATA_FIELDS,
                                        new ArrayList<>(Collections.singletonList(Phone.CONTENT_ITEM_TYPE)));
                                try{startActivityForResult(select,15);}
                                catch(RuntimeException ex){emit("pickerFailed",null);}
                            }else if(checkSelfPermission(Manifest.permission.READ_CONTACTS)==PackageManager.PERMISSION_GRANTED)worker.execute(()->contacts(null));
                            else requestPermissions(new String[]{Manifest.permission.READ_CONTACTS},12);
                            break;
                        case "open":
                            String n=m.optString("number");
                            if(!n.matches("[1-9][0-9]{6,14}")){emit("failed",null);break;}
                            Uri uri=new Uri.Builder().scheme("https").authority("wa.me").appendPath(n)
                              .appendQueryParameter("text",m.optString("text")).build();
                            Intent intent=new Intent(Intent.ACTION_VIEW,uri).setPackage(m.optBoolean("business")?"com.whatsapp.w4b":"com.whatsapp");
                            try{startActivity(intent);}catch(RuntimeException e){emit("failed",null);}
                            break;
                    }
                });
            }catch(JSONException ignored){}
        }
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] grants){
        super.onRequestPermissionsResult(code,permissions,grants);
        if(code==12&&grants.length>0&&grants[0]==PackageManager.PERMISSION_GRANTED)worker.execute(()->contacts(null));
        else emit("denied",null);
    }
    // Android 17 grants a temporary session for the chosen phone rows. Older
    // Android versions use the contacts provider after a runtime permission.
    private void contacts(Uri session){
        boolean picked=session!=null;
        String error=picked?"pickerFailed":"denied";
        String[] columns={picked?Phone.LOOKUP_KEY:Phone.CONTACT_ID,Phone.DISPLAY_NAME_PRIMARY,Phone.NUMBER};
        Map<String,JSONObject> rows=new LinkedHashMap<>();
        try(Cursor c=getContentResolver().query(picked?session:Phone.CONTENT_URI,columns,null,null,picked?null:Phone.DISPLAY_NAME)){
            if(c==null){emit(error,null);return;}
            while(c.moveToNext()){
                String id=c.isNull(0)?"row:"+c.getPosition():c.getString(0);
                if(!rows.containsKey(id))rows.put(id,new JSONObject().put("name",c.isNull(1)?"":c.getString(1)).put("phones",new JSONArray()));
                if(!c.isNull(2))rows.get(id).getJSONArray("phones").put(c.getString(2));
            }
            emit("contacts",new JSONArray(rows.values()));
        }catch(Exception ex){emit(error,null);}
    }
    private void authenticate(boolean ar){
        int allowed=BiometricManager.Authenticators.BIOMETRIC_STRONG|BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        if(getSystemService(BiometricManager.class).canAuthenticate(allowed)==BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED){emit("auth","none");return;}
        authenticating=true;
        BiometricPrompt prompt=new BiometricPrompt.Builder(this)
          .setTitle(ar?"فتح InviteAll":"Unlock InviteAll")
          .setAllowedAuthenticators(allowed)
          .build();
        prompt.authenticate(new CancellationSignal(),getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r){authenticating=false;emit("auth",true);}
            @Override public void onAuthenticationError(int code,CharSequence msg){authenticating=false;emit("auth",false);}
        });
    }
    private SecretKey key(boolean create)throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        String alias="inviteall.local.v1";
        if(ks.containsAlias(alias))return (SecretKey)ks.getKey(alias,null);
        if(!create)throw new IOException();
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
          .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    private void store(String json){
        AtomicFile file=new AtomicFile(new File(getNoBackupFilesDir(),"invites.bin"));
        try{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            if(json==null){
                if(!file.getBaseFile().exists()){emit("loaded",null);return;}
                byte[] data=file.readFully();
                cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,data,0,12));
                emit("loaded",new String(cipher.doFinal(data,12,data.length-12),StandardCharsets.UTF_8));
            }else{
                cipher.init(Cipher.ENCRYPT_MODE,key(true));
                byte[] data=cipher.doFinal(json.getBytes(StandardCharsets.UTF_8));
                FileOutputStream out=file.startWrite();
                try{out.write(cipher.getIV());out.write(data);file.finishWrite(out);}
                catch(Exception e){file.failWrite(out);throw e;}
                emit("saved",null);
            }
        }catch(Exception ex){emit(json==null?"loadError":"saveError",null);}
    }
}
