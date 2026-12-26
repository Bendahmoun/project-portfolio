package app.musubi.companion;

import android.app.Activity;
import android.graphics.Color;
import android.hardware.Camera;
import android.os.SystemClock;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Button;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.common.HybridBinarizer;
import java.util.Collections;
import java.util.EnumMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

final class QrScanner implements SurfaceHolder.Callback {
    private final Activity activity;
    private final java.util.function.Consumer<String> result;
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy=new AtomicBoolean(false);
    private final LinearLayout layout;
    private Camera camera;
    private volatile boolean stopped=false;
    private long last=0;
    QrScanner(Activity activity,java.util.function.Consumer<String> result){this.activity=activity;this.result=result;layout=new LinearLayout(activity);layout.setOrientation(LinearLayout.VERTICAL);layout.setBackgroundColor(Color.rgb(245,242,248));TextView title=new TextView(activity);title.setText("Scan the pairing QR shown by Musubi on your PC. Review the PC certificate before trusting it.");title.setTextColor(Color.rgb(51,44,63));title.setTextSize(17);title.setPadding(24,24,24,24);layout.addView(title);SurfaceView preview=new SurfaceView(activity);layout.addView(preview,new LinearLayout.LayoutParams(-1,0,1));preview.getHolder().addCallback(this);Button back=new Button(activity);back.setText("Cancel scan");back.setAllCaps(false);back.setOnClickListener(view->{stop();activity.recreate();});layout.addView(back);}
    View view(){return layout;}
    @Override public void surfaceCreated(SurfaceHolder holder){try{camera=Camera.open();Camera.Parameters parameters=camera.getParameters();Camera.Size best=null;for(Camera.Size size:parameters.getSupportedPreviewSizes())if(size.width<=800&&(best==null||size.width>best.width))best=size;if(best!=null)parameters.setPreviewSize(best.width,best.height);if(parameters.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))parameters.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);camera.setParameters(parameters);camera.setDisplayOrientation(90);camera.setPreviewDisplay(holder);camera.setPreviewCallback((data,current)->{long time=SystemClock.uptimeMillis();if(stopped||time-last<350||!busy.compareAndSet(false,true))return;last=time;Camera.Size size=current.getParameters().getPreviewSize();decoder.execute(()->{try{EnumMap<DecodeHintType,Object> hints=new EnumMap<>(DecodeHintType.class);hints.put(DecodeHintType.POSSIBLE_FORMATS,Collections.singletonList(BarcodeFormat.QR_CODE));MultiFormatReader reader=new MultiFormatReader();reader.setHints(hints);String value=reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new PlanarYUVLuminanceSource(data,size.width,size.height,0,0,size.width,size.height,false)))).getText();if(!stopped){stopped=true;activity.runOnUiThread(()->result.accept(value));}}catch(Exception ignored){}finally{busy.set(false);}});});camera.startPreview();}catch(Exception error){TextView warning=new TextView(activity);warning.setText("Camera unavailable. Cancel and use the pairing link instead.");layout.addView(warning);stop();}}
    @Override public void surfaceChanged(SurfaceHolder holder,int format,int width,int height){}
    @Override public void surfaceDestroyed(SurfaceHolder holder){stop();}
    void stop(){stopped=true;if(camera!=null){camera.setPreviewCallback(null);camera.stopPreview();camera.release();camera=null;}decoder.shutdownNow();}
}
