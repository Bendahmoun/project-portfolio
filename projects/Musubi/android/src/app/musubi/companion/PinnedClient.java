package app.musubi.companion;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.security.cert.CertificateException;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

public final class PinnedClient {
    public static String fingerprint(byte[] certificate) throws Exception {
        byte[] digest=MessageDigest.getInstance("SHA-256").digest(certificate);
        StringBuilder result=new StringBuilder();for(byte b:digest)result.append(String.format(java.util.Locale.ROOT,"%02x",b&255));return result.toString();
    }
    public static String request(String host,int port,String pin,String route,String token,String body) throws Exception {
        if(!PairLink.privateHost(host)||port<1024||port>65535||!pin.matches("[a-f0-9]{64}")||!java.util.Arrays.asList("/v1/pair","/v1/status","/v1/chat","/v1/history").contains(route))throw new IllegalArgumentException("Invalid PC connection.");
        if(token!=null&&!token.matches("[a-f0-9]{64}"))throw new IllegalArgumentException("Invalid phone credential.");
        X509TrustManager trust=new X509TrustManager() {
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] chain,String auth) throws CertificateException {throw new CertificateException("Client certificates are not used.");}
            public void checkServerTrusted(X509Certificate[] chain,String auth) throws CertificateException {
                try { if(chain==null||chain.length==0||!MessageDigest.isEqual(pin.getBytes(StandardCharsets.US_ASCII),fingerprint(chain[0].getEncoded()).getBytes(StandardCharsets.US_ASCII)))throw new CertificateException("PC certificate changed. Pair again from the PC.");chain[0].checkValidity(); }
                catch(CertificateException error){throw error;}catch(Exception error){throw new CertificateException(error);}
            }
        };
        SSLContext tls=SSLContext.getInstance("TLS");tls.init(null,new TrustManager[]{trust},null);
        HttpsURLConnection connection=(HttpsURLConnection)new URL("https://"+host+":"+port+route).openConnection();
        connection.setSSLSocketFactory(tls.getSocketFactory());
        // The explicit certificate pin authenticates this selected PC; no CA or DNS lookup is involved.
        connection.setHostnameVerifier((hostname,session)->host.equals(hostname));
        connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(8000);connection.setReadTimeout(route.equals("/v1/chat")?125000:10000);
        connection.setRequestProperty("Accept","application/json");
        if(token!=null)connection.setRequestProperty("Authorization","Bearer "+token);
        try {
            if(body!=null){connection.setRequestMethod("POST");connection.setDoOutput(true);connection.setRequestProperty("Content-Type","application/json");byte[] data=body.getBytes(StandardCharsets.UTF_8);connection.setFixedLengthStreamingMode(data.length);try(java.io.OutputStream out=connection.getOutputStream()){out.write(data);}}
            int status=connection.getResponseCode();if(status>=300&&status<400)throw new IllegalStateException("The PC redirected the connection. Pair again.");
            InputStream stream=status>=400?connection.getErrorStream():connection.getInputStream();if(stream==null){if(status>=400)throw new PcError(status,"{\"error\":\"PC denied this request. Review pairing or phone access.\"}");throw new IllegalStateException("No response from PC.");}
            ByteArrayOutputStream output=new ByteArrayOutputStream();byte[] part=new byte[8192];int count;
            try(InputStream input=stream){while((count=input.read(part))!=-1){if(output.size()+count>1000000)throw new IllegalStateException("PC response is too large.");output.write(part,0,count);}}
            String value=output.toString("UTF-8");
            if(status>=400)throw new PcError(status,value);return value;
        } finally {connection.disconnect();}
    }
    public static final class PcError extends Exception {public final int status; public final String body; PcError(int status,String body){super("PC request failed ("+status+")");this.status=status;this.body=body;}}
}
