package app.musubi.companion;

import java.net.URI;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.Map;

public final class PairLink {
    public final String host, pin, code;
    public final int port;
    private PairLink(String host, int port, String pin, String code) { this.host=host;this.port=port;this.pin=pin;this.code=code; }
    public static boolean privateHost(String host) {
        if(!host.matches("(?:127\\.\\d+\\.\\d+\\.\\d+|10\\.\\d+\\.\\d+\\.\\d+|192\\.168\\.\\d+\\.\\d+|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+)"))return false;
        for(String part:host.split("\\."))if(Integer.parseInt(part)>255)return false;
        return true;
    }
    public static PairLink parse(String text) throws Exception {
        if(text.length()>600)throw new IllegalArgumentException("Pairing link is too long.");
        URI uri=new URI(text.trim());
        if(!"musubi".equals(uri.getScheme())||!"pair".equals(uri.getHost())||uri.getUserInfo()!=null||uri.getPort()!=-1||uri.getFragment()!=null||!"".equals(uri.getPath()))throw new IllegalArgumentException("Paste the pairing link from Musubi on your PC.");
        Map<String,String> fields=new HashMap<>();
        if(uri.getRawQuery()==null)throw new IllegalArgumentException("The pairing link is incomplete.");
        for(String part:uri.getRawQuery().split("&")) { String[] pair=part.split("=",2);if(pair.length!=2||fields.put(URLDecoder.decode(pair[0],"UTF-8"),URLDecoder.decode(pair[1],"UTF-8"))!=null)throw new IllegalArgumentException("Invalid pairing fields."); }
        if(fields.size()!=4||!fields.keySet().containsAll(java.util.Arrays.asList("host","port","pin","code")))throw new IllegalArgumentException("Unexpected pairing fields.");
        String host=fields.get("host"),pin=fields.get("pin"),code=fields.get("code");
        int port=Integer.parseInt(fields.get("port"));
        if(!privateHost(host)||port<1024||port>65535||!pin.matches("[a-f0-9]{64}")||!code.matches("[a-f0-9]{48}"))throw new IllegalArgumentException("The PC address or pairing proof is invalid.");
        return new PairLink(host,port,pin,code);
    }
}
