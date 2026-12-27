// Checks of the class library, run inside the emulator by tests/emulator/class_library.py. Each prints
// `ok NAME` or `FAIL NAME`, and `done` ends the run.
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.util.Date;
import java.util.Enumeration;
import java.util.Vector;
import javax.bluetooth.DataElement;
import javax.bluetooth.DeviceClass;
import javax.bluetooth.DiscoveryAgent;
import javax.bluetooth.DiscoveryListener;
import javax.bluetooth.L2CAPConnection;
import javax.bluetooth.L2CAPConnectionNotifier;
import javax.bluetooth.LocalDevice;
import javax.bluetooth.RemoteDevice;
import javax.bluetooth.ServiceRecord;
import javax.bluetooth.UUID;
import javax.microedition.io.StreamConnectionNotifier;
import java.util.TimeZone;
import java.util.Timer;
import java.util.TimerTask;
import javax.microedition.io.Connector;
import javax.microedition.io.HttpConnection;
import javax.microedition.io.HttpsConnection;
import javax.microedition.io.ServerSocketConnection;
import javax.microedition.io.SocketConnection;
import javax.microedition.io.StreamConnection;
import javax.microedition.io.file.FileConnection;
import javax.microedition.io.file.FileSystemRegistry;
import javax.microedition.io.InputConnection;
import javax.microedition.lcdui.Canvas;
import javax.microedition.lcdui.Command;
import javax.microedition.lcdui.Display;
import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;
import javax.microedition.lcdui.ImageItem;
import javax.microedition.media.Manager;
import javax.microedition.media.MediaException;
import javax.microedition.media.Player;
import javax.microedition.media.PlayerListener;
import javax.microedition.media.control.VideoControl;
import javax.microedition.midlet.MIDlet;
import javax.wireless.messaging.MessageConnection;
import javax.wireless.messaging.MessageListener;
import javax.wireless.messaging.TextMessage;

public class Checks extends MIDlet implements Runnable {
    static int starts, pauses, shows, hides, sizes, sizedTo, ticks, told, heard;
    boolean begun;
    Screen screen;

    static void check(String name, boolean good) { System.out.println((good ? "ok " : "FAIL ") + name); }
    static void fail(String name, Throwable t) { System.out.println("FAIL " + name + " " + t); }

    public void startApp() {
        starts++;
        if (begun) return;
        begun = true;
        try {
            screen = new Screen();
            Display.getDisplay(this).setCurrent(screen);
        } catch (Throwable t) { fail("screen", t); }
        new Thread(this).start();
    }
    public void pauseApp() { pauses++; }
    public void destroyApp(boolean now) { }

    static String text(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int c = in.read(); c >= 0; c = in.read()) out.write(c);
        return new String(out.toByteArray());
    }

    public void run() {
        try { stubs(); } catch (Throwable t) { fail("stubs", t); }
        try { resources(); } catch (Throwable t) { fail("resources", t); }
        try { connections(); } catch (Throwable t) { fail("connections", t); }
        try { messages(); } catch (Throwable t) { fail("messages", t); }
        try { streams(); } catch (Throwable t) { fail("streams", t); }
        try { drawing(); } catch (Throwable t) { fail("drawing", t); }
        try { vendors(); } catch (Throwable t) { fail("vendors", t); }
        try { properties(); } catch (Throwable t) { fail("properties", t); }
        try { timers(); } catch (Throwable t) { fail("timers", t); }
        // tests/emulator/class_library.py runs twice: with a host that can do everything, and with one that can do nothing.
        if ("yes".equals(System.getProperty("checks.host"))) {
            try { web(); } catch (Throwable t) { fail("web", t); }
            try { files(); } catch (Throwable t) { fail("files", t); }
            try { sockets(); } catch (Throwable t) { fail("sockets", t); }
            try { camera(); } catch (Throwable t) { fail("camera", t); }
            try { bluetooth(); } catch (Throwable t) { fail("bluetooth", t); }
        } else {
            try { alone(); } catch (Throwable t) { fail("alone", t); }
        }
        try { aside(); } catch (Throwable t) { fail("aside", t); }
        System.out.println("done");
        // With a camera the run ends looking through it, and tests/emulator/class_library.py reads the screen.
        if ("yes".equals(System.getProperty("checks.host"))) {
            try { viewfinder(); } catch (Throwable t) { fail("viewfinder", t); }
        } else {
            notifyDestroyed();
        }
    }

    // Methods that do nothing must still answer what the specification says.
    void stubs() throws Exception {
        InputStream in = new InputStream() { public int read() { return -1; } };
        check("stream.available", in.available() == 0);
        check("stream.markSupported", !in.markSupported());
        check("zone.daylight", !TimeZone.getDefault().useDaylightTime());
        check("float.bits", Float.floatToIntBits(1.0f) == 0x3f800000 && Float.intBitsToFloat(0x40000000) == 2.0f);
        check("double.bits", Double.doubleToLongBits(1.0) == 0x3ff0000000000000L && Double.longBitsToDouble(0x4000000000000000L) == 2.0);
        ArrayIndexOutOfBoundsException e = new ArrayIndexOutOfBoundsException(7);
        check("index.message", e.getMessage() != null && e.getMessage().indexOf('7') >= 0);
        new Command(null, Command.OK, 1);
        check("command.null", true);
        ByteArrayOutputStream sub = new ByteArrayOutputStream() { };
        sub.write(new byte[] { 1, 2, 3 }, 0, 3);
        check("stream.subclass", sub.size() == 3);
    }

    void resources() throws Exception {
        check("resource.plain", "hello from the jar".equals(text(getClass().getResourceAsStream("/data/hello.txt"))));
        check("resource.backslash", "hello from the jar".equals(text(getClass().getResourceAsStream("\\data\\hello.txt"))));
        check("resource.slashes", "hello from the jar".equals(text(getClass().getResourceAsStream("//data//hello.txt"))));
        check("resource.accent", "hello from the jar".equals(text(getClass().getResourceAsStream("/data/caf\u00e9.txt"))));
        check("resource.missing.accent", getClass().getResourceAsStream("/\u0438\u0433\u0440\u0430.png") == null);
        check("resource.missing", getClass().getResourceAsStream("/nothing.here") == null);
    }

    void connections() throws Exception {
        InputConnection c = (InputConnection) Connector.open("resource:/data/hello.txt");
        check("connect.resource", "hello from the jar".equals(text(c.openInputStream())));
        c.close();
        InputStream in = Connector.openInputStream("resource://side.bin");
        check("connect.stream", in.read() == 0 && in.read() == 1);
        boolean refused = false;
        // A kind of connection nobody provides.
        try { Connector.open("comm:0"); } catch (Exception x) { refused = x.getClass().getName().endsWith("ConnectionNotFoundException"); }
        check("connect.unknown", refused);
    }

    void messages() throws Exception {
        final MessageConnection c = (MessageConnection) Connector.open("sms://+15550100");
        c.setMessageListener(new MessageListener() { public void notifyIncomingMessage(MessageConnection from) { told++; } });
        TextMessage m = (TextMessage) c.newMessage(MessageConnection.TEXT_MESSAGE);
        m.setPayloadText("hi");
        check("sms.text", "hi".equals(m.getPayloadText()));
        c.send(m);
        check("sms.listener", told == 1);
        c.close();
        boolean bad = false;
        try { Connector.open("sms://not a number"); } catch (Exception x) { bad = true; }
        check("sms.address", bad);
    }

    void streams() throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        DataOutputStream out = new DataOutputStream(b);
        out.writeUTF("caf\u00e9");
        out.writeLong(-2L);
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(b.toByteArray()));
        check("data.utf", "caf\u00e9".equals(DataInputStream.readUTF(in)));
        check("data.long", in.readLong() == -2L);
    }

    void drawing() throws Exception {
        int[] red = new int[16];
        for (int i = 0; i < 16; i++) red[i] = 0xffff0000;
        Image small = Image.createRGBImage(red, 4, 4, false);
        Image big = Image.createImage(8, 8);
        Graphics g = big.getGraphics();
        // A region that leaves its picture: the part inside is drawn, the rest is left alone.
        g.drawRegion(small, 2, 2, 4, 4, 0, 0, 0, Graphics.TOP | Graphics.LEFT);
        int[] got = new int[64];
        big.getRGB(got, 0, 8, 0, 0, 8, 8);
        check("region.inside", (got[0] & 0xffffff) == 0xff0000 && (got[9] & 0xffffff) == 0xff0000);
        check("region.outside", (got[2] & 0xffffff) == 0xffffff && (got[18] & 0xffffff) == 0xffffff);
        g.drawRegion(small, -3, -3, 4, 4, 5, 4, 4, Graphics.TOP | Graphics.LEFT);
        g.drawRegion(small, 100, 100, 4, 4, 0, 0, 0, Graphics.TOP | Graphics.LEFT);
        check("region.far", true);
        boolean refused = false;
        try { g.drawRegion(small, 0, 0, 4, 4, 9, 0, 0, Graphics.TOP | Graphics.LEFT); } catch (IllegalArgumentException x) { refused = true; }
        check("region.transform", refused);
        refused = false;
        try { g.copyArea(6, 6, 4, 4, 0, 0, Graphics.TOP | Graphics.LEFT); } catch (IllegalArgumentException x) { refused = true; }
        check("copy.outside", refused);
    }

    void vendors() throws Exception {
        com.siemens.mp.io.Connection c = new com.siemens.mp.io.Connection("peer");
        c.setListener(new com.siemens.mp.io.ConnectionListener() { public void receiveData(byte[] d) { heard += d.length; } });
        c.send(new byte[] { 1, 2, 3 });
        check("siemens.loopback", heard == 3 && c.getListener() != null);
    }

    void properties() throws Exception {
        check("property.jar", "42".equals(getAppProperty("Checks-Number")) && Integer.parseInt(getAppProperty("Checks-Number")) == 42);
        check("property.missing", getAppProperty("No-Such-Thing") == null);
        check("property.platform", System.getProperty("microedition.platform") != null);
        // A phone has a camera when its host has one.
        String host = System.getProperty("checks.host");
        check("property.capture", ("yes".equals(host) ? "true" : "false").equals(System.getProperty("supports.video.capture")));
        check("property.snapshots", "yes".equals(host) == (System.getProperty("video.snapshot.encodings") != null));
        check("property.recording", "false".equals(System.getProperty("supports.audio.capture")) && "false".equals(System.getProperty("supports.recording")));
        // tests/emulator/class_library.py passes a JAD with one attribute and two system properties.
        check("property.jad", "from the jad".equals(getAppProperty("Checks-Extra")));
        check("property.host", "de-DE".equals(System.getProperty("microedition.locale")) && "yes".equals(System.getProperty("checks.own")));
    }

    void timers() throws Exception {
        Timer t = new Timer();
        t.schedule(new TimerTask() { public void run() { ticks++; } }, new Date(), 50L);
        Thread.sleep(400);
        t.cancel();
        // A run that had already begun may still finish.
        Thread.sleep(20);
        int seen = ticks;
        check("timer.date", seen >= 4 && seen <= 10);
        Thread.sleep(200);
        check("timer.cancel", ticks == seen);
    }

    // Without a host that helps, each kind of connection fails as on a phone that lacks it.
    static String refusal(String name) {
        try { Connector.open(name); } catch (Exception e) { return e.getClass().getName(); }
        return "opened";
    }
    void alone() throws Exception {
        check("alone.http", "java.io.IOException".equals(refusal("http://echo/")));
        check("alone.socket", "java.io.IOException".equals(refusal("socket://echo:7")));
        check("alone.file", refusal("file:///c:/a.txt").endsWith("ConnectionNotFoundException"));
        String radio = "none";
        try { LocalDevice.getLocalDevice(); } catch (Exception e) { radio = e.getClass().getName(); }
        check("alone.bluetooth", radio.endsWith("BluetoothStateException") && !LocalDevice.isPowerOn() && refusal("btspp://0A0B0C0D0E0F:1").endsWith("ConnectionNotFoundException"));
        String camera = "none";
        try { Manager.createPlayer("capture://video"); } catch (Exception e) { camera = e.getClass().getName(); }
        check("alone.camera", camera.endsWith("MediaException"));
        check("alone.roots", !FileSystemRegistry.listRoots().hasMoreElements() && System.getProperty("microedition.io.file.FileConnection.version") == null);
    }

    // tests/emulator/class_library.py runs with a host that answers from memory (cli/host.blood): its server
    // `echo` sends back the request, `moved` redirects and no other exists.
    void web() throws Exception {
        HttpConnection c = (HttpConnection) Connector.open("http://echo/path/file.txt?x=1#top");
        check("http.parts", "http".equals(c.getProtocol()) && "echo".equals(c.getHost()) && c.getPort() == 80
            && "/path/file.txt".equals(c.getFile()) && "x=1".equals(c.getQuery()) && "top".equals(c.getRef()));
        c.setRequestMethod(HttpConnection.POST);
        c.setRequestProperty("User-Agent", "one");
        c.setRequestProperty("user-agent", "two");
        check("http.property", "two".equals(c.getRequestProperty("USER-AGENT")));
        OutputStream out = c.openOutputStream();
        out.write("body!".getBytes());
        out.close();
        check("http.code", c.getResponseCode() == 200 && "OK".equals(c.getResponseMessage()));
        check("http.header", "text/plain".equals(c.getType()) && c.getHeaderFieldInt("x-count", 0) == 7
            && "X-Count".equals(c.getHeaderFieldKey(2)) && "7".equals(c.getHeaderField(2)) && c.getHeaderField("nope") == null && c.getLength() == -1);
        check("http.date", c.getDate() == 784111777000L && c.getExpiration() == 0);
        String body = text(c.openInputStream());
        check("http.body", body.startsWith("POST http://echo/path/file.txt?x=1#top\n") && body.indexOf("user-agent: two\n") > 0 && body.endsWith("\nbody!"));
        boolean late = false;
        try { c.setRequestProperty("A", "b"); } catch (Exception e) { late = e instanceof IOException; }
        check("http.late", late);
        c.close();
        c = (HttpConnection) Connector.open("http://moved/");
        check("http.redirect", c.getResponseCode() == 302 && "http://echo/".equals(c.getHeaderField("Location")));
        boolean failed = false;
        try { ((HttpConnection) Connector.open("http://gone/")).getResponseCode(); } catch (Exception e) { failed = e instanceof IOException; }
        check("http.gone", failed);
        check("http.stream", text(Connector.openInputStream("http://echo/a")).startsWith("GET http://echo/a\n"));
        check("http.data", Connector.openDataInputStream("http://echo/a").readUnsignedByte() == 'G');
        HttpsConnection s = (HttpsConnection) Connector.open("https://echo/");
        check("https.port", s.getPort() == 443 && "https".equals(s.getProtocol()) && "TLS".equals(s.getSecurityInfo().getProtocolName()));
    }

    // The same host keeps files in memory, on the drives c: and e:.
    void files() throws Exception {
        java.util.Enumeration roots = FileSystemRegistry.listRoots();
        check("file.roots", "c:/".equals(roots.nextElement()) && "e:/".equals(roots.nextElement()) && !roots.hasMoreElements());
        check("file.version", "1.0".equals(System.getProperty("microedition.io.file.FileConnection.version")));
        FileConnection dir = (FileConnection) Connector.open("file:///c:/saves/");
        check("file.names", "saves/".equals(dir.getName()) && "/c:/".equals(dir.getPath()) && "file:///c:/saves/".equals(dir.getURL()));
        check("file.absent", !dir.exists() && !dir.isDirectory());
        dir.mkdir();
        check("file.mkdir", dir.exists() && dir.isDirectory());
        FileConnection f = (FileConnection) Connector.open("file:///c:/saves/one.dat");
        check("file.new", !f.exists());
        f.create();
        boolean twice = false;
        try { f.create(); } catch (Exception e) { twice = e instanceof IOException; }
        check("file.create", f.exists() && !f.isDirectory() && f.fileSize() == 0 && twice && f.canRead() && f.canWrite());
        DataOutputStream out = f.openDataOutputStream();
        out.writeInt(0x01020304);
        out.writeUTF("saved");
        boolean busy = false;
        try { f.openOutputStream(); } catch (Exception e) { busy = e instanceof IOException; }
        out.close();
        check("file.write", f.fileSize() == 11 && busy && f.lastModified() > 0);
        DataInputStream in = f.openDataInputStream();
        check("file.read", in.readInt() == 0x01020304 && "saved".equals(in.readUTF()) && in.read() == -1);
        OutputStream more = f.openOutputStream(2);
        more.write(new byte[] { 9, 9 });
        more.close();
        byte[] all = new byte[11];
        new DataInputStream(f.openInputStream()).readFully(all);
        check("file.offset", all[0] == 1 && all[1] == 2 && all[2] == 9 && all[3] == 9 && all[4] == 0 && f.fileSize() == 11);
        f.truncate(4);
        check("file.truncate", f.fileSize() == 4);
        ((FileConnection) Connector.open("file:///c:/saves/two.txt")).create();
        ((FileConnection) Connector.open("file:///c:/saves/Deep/")).mkdir();
        java.util.Enumeration e = dir.list();
        check("file.list", "Deep/".equals(e.nextElement()) && "one.dat".equals(e.nextElement()) && "two.txt".equals(e.nextElement()) && !e.hasMoreElements());
        e = dir.list("*.txt", false);
        check("file.filter", "two.txt".equals(e.nextElement()) && !e.hasMoreElements());
        check("file.sizes", dir.directorySize(false) == 4 && dir.totalSize() > dir.availableSize() && dir.availableSize() > 0);
        f.rename("uno.dat");
        check("file.rename", "uno.dat".equals(f.getName()) && f.exists() && !((FileConnection) Connector.open("file:///c:/saves/one.dat")).exists());
        dir.setFileConnection("uno.dat");
        check("file.into", "uno.dat".equals(dir.getName()) && "/c:/saves/".equals(dir.getPath()) && dir.fileSize() == 4);
        dir.setFileConnection("..");
        check("file.up", "saves/".equals(dir.getName()) && "/c:/".equals(dir.getPath()) && dir.isDirectory());
        f.delete();
        check("file.delete", !f.exists());
        f.close();
        boolean closed = false;
        try { f.exists(); } catch (RuntimeException x) { closed = true; }
        check("file.closed", closed && !f.isOpen());
        boolean bad = false;
        try { Connector.open("file:///c:/../etc/passwd"); } catch (IllegalArgumentException x) { bad = true; }
        check("file.escape", bad);
        OutputStream direct = Connector.openOutputStream("file:///e:/note.txt");
        direct.write("hi".getBytes());
        direct.close();
        check("file.direct", "hi".equals(text(Connector.openInputStream("file:///e:/note.txt"))));
    }

    // The host's server `echo` sends back what it gets, three bytes at a time, so every read
    // here has to wait for the rest; `localhost` reaches a listener opened in the same game.
    static String events = "";
    void camera() throws Exception {
        Player p = Manager.createPlayer("capture://video");
        check("camera.new", p.getState() == Player.UNREALIZED);
        String early = "none";
        try { p.getControl("VideoControl"); } catch (IllegalStateException e) { early = "refused"; }
        check("camera.early", early.equals("refused"));
        p.addPlayerListener(new PlayerListener() {
            public void playerUpdate(Player from, String event, Object data) { events += event + " "; }
        });
        p.realize();
        check("camera.realize", p.getState() == Player.REALIZED);
        VideoControl v = (VideoControl) p.getControl("VideoControl");
        check("camera.control", v != null && p.getControl("javax.microedition.media.control.VideoControl") == v && p.getControl("VolumeControl") == null && p.getControls().length == 1);
        check("camera.source", v.getSourceWidth() == 640 && v.getSourceHeight() == 480);
        check("camera.canvas", v.initDisplayMode(VideoControl.USE_DIRECT_VIDEO, screen) == null && v.getDisplayWidth() == screen.getWidth() && v.getDisplayHeight() == screen.getHeight());
        v.setDisplayLocation(5, 6);
        v.setDisplaySize(40, 30);
        check("camera.place", v.getDisplayX() == 5 && v.getDisplayY() == 6 && v.getDisplayWidth() == 40 && v.getDisplayHeight() == 30);
        v.setDisplayFullScreen(true);
        check("camera.full", v.getDisplayX() == 0 && v.getDisplayY() == 0 && v.getDisplayWidth() == screen.getWidth());
        v.setDisplayFullScreen(false);
        String size = "none";
        try { v.setDisplaySize(0, 10); } catch (IllegalArgumentException e) { size = "refused"; }
        check("camera.size", size.equals("refused") && v.getDisplayWidth() == 40);
        // In a form the picture goes into an item, where a game can read it back.
        Object item = v.initDisplayMode(VideoControl.USE_GUI_PRIMITIVE, null);
        check("camera.item", item instanceof ImageItem && v.getDisplayWidth() == 64 && v.getDisplayHeight() == 48);
        v.setDisplaySize(8, 6);
        p.start();
        check("camera.start", p.getState() == Player.STARTED && p.getDuration() == Player.TIME_UNKNOWN);
        Thread.sleep(200);
        Image seen = ((ImageItem) item).getImage();
        int[] px = new int[48];
        seen.getRGB(px, 0, 8, 0, 0, 8, 6);
        check("camera.picture", seen.getWidth() == 8 && px[0] == 0xFFC80000 && px[8 * 5 + 7] == 0xFFC80507);
        byte[] shot = v.getSnapshot(null);
        Image photo = Image.createImage(shot, 0, shot.length);
        check("camera.shot", photo.getWidth() == 2 && photo.getHeight() == 1);
        check("camera.shot.sized", v.getSnapshot("encoding=png&width=2&height=1").length == shot.length);
        String none = "none";
        try { v.getSnapshot("encoding=none"); } catch (Exception e) { if (e instanceof MediaException) none = "refused"; }
        check("camera.shot.fails", none.equals("refused"));
        p.stop();
        check("camera.stop", p.getState() == Player.PREFETCHED);
        p.close();
        Thread.sleep(100);
        check("camera.close", p.getState() == Player.CLOSED && events.equals("started stopped closed "));
        String late = "none";
        try { v.getSnapshot(null); } catch (IllegalStateException e) { late = "refused"; }
        check("camera.closed", late.equals("refused"));
        // The player says no: the game is told so, as a phone that asks before it films.
        String refused = "none";
        try { Manager.createPlayer("capture://video?refuse").start(); } catch (SecurityException e) { refused = "refused"; }
        check("camera.refused", refused.equals("refused"));
        String sound = "none";
        try { Manager.createPlayer("capture://audio"); } catch (Exception e) { if (e instanceof MediaException) sound = "refused"; }
        check("camera.sound", sound.equals("refused"));
    }
    /** Hears what a search by Bluetooth finds. */
    static class Finder implements DiscoveryListener {
        Vector devices = new Vector();
        int major = -1, inquiry = -1, search = -1, searched = -1;
        ServiceRecord[] records = new ServiceRecord[0];
        public void deviceDiscovered(RemoteDevice d, DeviceClass c) { devices.addElement(d); major = c.getMajorDeviceClass(); }
        public void inquiryCompleted(int how) { inquiry = how; }
        public void servicesDiscovered(int id, ServiceRecord[] found) { records = found; searched = id; }
        public void serviceSearchCompleted(int id, int how) { search = how; searched = id; }
        void await(boolean services) throws Exception { for (int i = 0; i < 100 && (services ? search : inquiry) < 0; i++) Thread.sleep(20); }
    }
    static class Far extends RemoteDevice { Far(String address) { super(address); } }
    static String packets = "";
    static String served = "";
    void bluetooth() throws Exception {
        final LocalDevice me = LocalDevice.getLocalDevice();
        check("bt.self", me == LocalDevice.getLocalDevice() && "001122334455".equals(me.getBluetoothAddress()) && "Test phone".equals(me.getFriendlyName()) && LocalDevice.isPowerOn());
        check("bt.property", "1.1".equals(LocalDevice.getProperty("bluetooth.api.version")) && LocalDevice.getProperty("nothing") == null && me.getDeviceClass().getMajorDeviceClass() == 0x200);
        check("bt.show", me.setDiscoverable(DiscoveryAgent.GIAC) && me.getDiscoverable() == DiscoveryAgent.GIAC);
        String hidden = "none";
        try { me.setDiscoverable(77); } catch (IllegalArgumentException e) { hidden = "refused"; }
        check("bt.show.bad", hidden.equals("refused"));

        UUID u = new UUID("F0E0D0C0B0A000908070605040302010", false);
        check("bt.uuid", new UUID(0x1101).toString().equals("110100001000800000805F9B34FB") && new UUID("1101", true).equals(new UUID(0x1101))
            && u.toString().equals("F0E0D0C0B0A000908070605040302010") && !u.equals(new UUID(0x1101)) && !u.equals("F0E0")
            && u.hashCode() == new UUID("f0e0d0c0b0a000908070605040302010", false).hashCode() && new UUID("0", true).toString().equals("1000800000805F9B34FB"));
        String bad = "";
        try { new UUID("", false); } catch (IllegalArgumentException e) { bad += "empty "; }
        try { new UUID("123456789", true); } catch (IllegalArgumentException e) { bad += "long "; }
        try { new UUID("12G4", true); } catch (NumberFormatException e) { bad += "digit "; }
        try { new UUID(-1); } catch (IllegalArgumentException e) { bad += "negative "; }
        try { new UUID(null, true); } catch (NullPointerException e) { bad += "null"; }
        check("bt.uuid.bad", bad.equals("empty long digit negative null"));

        DataElement list = new DataElement(DataElement.DATSEQ);
        list.addElement(new DataElement(DataElement.U_INT_2, 513));
        list.addElement(new DataElement(DataElement.STRING, "level 3"));
        DataElement yes = new DataElement(true);
        list.addElement(yes);
        list.addElement(new DataElement(DataElement.UUID, u));
        list.addElement(new DataElement(DataElement.U_INT_8, new byte[] { 1, 2, 3, 4, 5, 6, 7, -8 }));
        list.insertElementAt(new DataElement(DataElement.INT_4, -7), 0);
        Enumeration e = (Enumeration) list.getValue();
        check("bt.element", list.getSize() == 6 && ((DataElement) e.nextElement()).getLong() == -7 && ((DataElement) e.nextElement()).getLong() == 513
            && list.getDataType() == DataElement.DATSEQ && yes.getBoolean() && new DataElement(DataElement.NULL).getDataType() == 0);
        check("bt.element.remove", list.removeElement(yes) && !list.removeElement(yes) && list.getSize() == 5);
        list.insertElementAt(yes, 3);
        bad = "";
        try { new DataElement(DataElement.STRING, "x").getLong(); } catch (ClassCastException x) { bad += "cast "; }
        try { new DataElement(DataElement.U_INT_1, 256); } catch (IllegalArgumentException x) { bad += "range "; }
        try { new DataElement(DataElement.STRING, u); } catch (IllegalArgumentException x) { bad += "type "; }
        try { new DataElement(DataElement.U_INT_2); } catch (IllegalArgumentException x) { bad += "kind "; }
        try { yes.addElement(yes); } catch (ClassCastException x) { bad += "list "; }
        try { list.insertElementAt(yes, 9); } catch (IndexOutOfBoundsException x) { bad += "index"; }
        check("bt.element.bad", bad.equals("cast range type kind list index"));

        // A service of this phone, whose record the game adds to.
        final L2CAPConnectionNotifier server = (L2CAPConnectionNotifier) Connector.open("btl2cap://localhost:F0E0D0C0B0A000908070605040302010;name=Checks");
        ServiceRecord mine = me.getRecord(server);
        check("bt.record", "Checks".equals(mine.getAttributeValue(0x0100).getValue()) && mine.getHostDevice() == null && mine.getAttributeIDs().length == 3 && mine.getAttributeValue(0x4321) == null
            && "btl2cap://localhost:F0E0D0C0B0A000908070605040302010;authenticate=true;encrypt=false;master=true".equals(mine.getConnectionURL(ServiceRecord.AUTHENTICATE_NOENCRYPT, true)));
        check("bt.record.set", mine.setAttributeValue(0x4321, list) && mine.setAttributeValue(0x4322, yes) && mine.setAttributeValue(0x4322, null) && !mine.setAttributeValue(0x4322, null) && mine.getAttributeIDs().length == 4);
        me.updateRecord(mine);

        DiscoveryAgent agent = me.getDiscoveryAgent();
        Finder f = new Finder();
        check("bt.find", agent.startInquiry(DiscoveryAgent.GIAC, f) && !agent.startInquiry(DiscoveryAgent.GIAC, f));
        f.await(false);
        RemoteDevice other = f.devices.size() == 1 ? (RemoteDevice) f.devices.elementAt(0) : new Far("000000000000");
        check("bt.found", f.devices.size() == 1 && f.inquiry == DiscoveryListener.INQUIRY_COMPLETED && "0A0B0C0D0E0F".equals(other.getBluetoothAddress()) && f.major == 0x200
            && agent.retrieveDevices(DiscoveryAgent.CACHED).length == 1 && agent.retrieveDevices(DiscoveryAgent.PREKNOWN) == null);
        check("bt.name", "Other phone".equals(other.getFriendlyName(false)) && "Other phone".equals(other.getFriendlyName(true)) && other.equals(new Far("0a0b0c0d0e0f")) && !other.isAuthenticated());
        Finder gone = new Finder();
        check("bt.find.stop", agent.startInquiry(DiscoveryAgent.LIAC, gone) && agent.cancelInquiry(gone) && !agent.cancelInquiry(gone));
        gone.await(false);
        Thread.sleep(100);
        check("bt.find.stopped", gone.inquiry == DiscoveryListener.INQUIRY_TERMINATED && gone.devices.size() == 0);

        int id = agent.searchServices(new int[] { 0x0100, 0x4321 }, new UUID[] { u }, other, f);
        f.await(true);
        check("bt.search", id > 0 && f.searched == id && f.search == DiscoveryListener.SERVICE_SEARCH_COMPLETED && f.records.length == 1);
        ServiceRecord found = f.records.length == 1 ? f.records[0] : mine;
        DataElement sent = found.getAttributeValue(0x4321);
        Enumeration got = (Enumeration) sent.getValue();
        boolean same = ((DataElement) got.nextElement()).getLong() == -7 && ((DataElement) got.nextElement()).getLong() == 513 && "level 3".equals(((DataElement) got.nextElement()).getValue())
            && ((DataElement) got.nextElement()).getBoolean() && u.equals(((DataElement) got.nextElement()).getValue());
        DataElement wide = (DataElement) got.nextElement();
        check("bt.attributes", same && sent.getSize() == 6 && wide.getDataType() == DataElement.U_INT_8 && ((byte[]) wide.getValue())[7] == -8 && "Checks".equals(found.getAttributeValue(0x0100).getValue())
            && other.equals(found.getHostDevice()) && found.populateRecord(new int[] { 0x4321 }));
        DataElement classes = found.getAttributeValue(0x0001);
        DataElement ways = found.getAttributeValue(0x0004);
        check("bt.classes", classes.getSize() == 1 && u.equals(((DataElement) ((Enumeration) classes.getValue()).nextElement()).getValue()) && ways.getSize() == 1);
        Finder none = new Finder();
        agent.searchServices(null, new UUID[] { new UUID(0x1234) }, other, none);
        none.await(true);
        Finder far = new Finder();
        int farId = agent.searchServices(null, new UUID[] { u }, new Far("111111111111"), far);
        far.await(true);
        check("bt.search.none", none.search == DiscoveryListener.SERVICE_SEARCH_NO_RECORDS && far.search == DiscoveryListener.SERVICE_SEARCH_DEVICE_NOT_REACHABLE && far.searched == farId && !agent.cancelServiceSearch(farId));
        Finder dropped = new Finder();
        int droppedId = agent.searchServices(null, new UUID[] { u }, other, dropped);
        check("bt.search.stop", agent.cancelServiceSearch(droppedId));
        dropped.await(true);
        Thread.sleep(100);
        check("bt.search.stopped", dropped.search == DiscoveryListener.SERVICE_SEARCH_TERMINATED && dropped.records.length == 0);

        // Packets both ways. One too long for the array it is read into loses its end and no more.
        final String url = found.getConnectionURL(ServiceRecord.NOAUTHENTICATE_NOENCRYPT, false);
        check("bt.url", url.startsWith("btl2cap://0A0B0C0D0E0F:") && url.endsWith(";authenticate=false;encrypt=false;master=false") && url.equals(agent.selectService(u, 0, false)));
        Thread host = new Thread() {
            public void run() {
                try {
                    L2CAPConnection in = server.acceptAndOpen();
                    byte[] big = new byte[in.getReceiveMTU()];
                    byte[] small = new byte[2];
                    int a = in.receive(big);
                    int b = in.receive(small);
                    int c = in.receive(big);
                    packets = a + " " + b + " " + c + " " + small[0] + small[1] + big[0] + " " + RemoteDevice.getRemoteDevice(in).getBluetoothAddress();
                    in.send(new byte[] { 7, 7 });
                    try { in.receive(big); packets += " open"; } catch (Exception e) { packets += e instanceof IOException ? " closed" : " odd"; }
                    in.close();
                } catch (Throwable t) { packets = "failed " + t; }
            }
        };
        host.start();
        L2CAPConnection out = (L2CAPConnection) Connector.open(url);
        boolean quiet = !out.ready();
        out.send(new byte[] { 1, 2, 3 });
        out.send(new byte[] { 4, 5, 6, 7, 8 });
        out.send(new byte[] { 9 });
        byte[] back = new byte[10];
        int n = out.receive(back);
        check("bt.packets", quiet && n == 2 && back[0] == 7 && out.getTransmitMTU() == 672 && "0A0B0C0D0E0F".equals(RemoteDevice.getRemoteDevice(out).getBluetoothAddress()));
        out.close();
        host.join();
        check("bt.packets.far", packets.equals("3 2 1 459 0A0B0C0D0E0F closed"));
        String shut = "none";
        try { out.send(back); } catch (Exception x) { if (x instanceof IOException) shut = "refused"; }
        server.close();
        check("bt.closed", shut.equals("refused") && agent.selectService(u, 0, false) == null);

        // A serial port: streams.
        final StreamConnectionNotifier port = (StreamConnectionNotifier) Connector.open("btspp://localhost:" + new UUID(0x1101) + ";name=Serial;authenticate=false");
        ServiceRecord serial = me.getRecord(port);
        check("bt.serial.record", serial.getAttributeValue(0x0004).getSize() == 2 && serial.getAttributeValue(0x0001).getSize() == 2 && "Serial".equals(serial.getAttributeValue(0x0100).getValue()));
        String line = agent.selectService(new UUID(0x1101), ServiceRecord.NOAUTHENTICATE_NOENCRYPT, false);
        Thread other2 = new Thread() {
            public void run() {
                try {
                    StreamConnection c = port.acceptAndOpen();
                    DataInputStream in = c.openDataInputStream();
                    served = in.readUTF() + " from " + RemoteDevice.getRemoteDevice(c).getBluetoothAddress();
                    OutputStream o = c.openOutputStream();
                    o.write(42);
                    o.close();
                    c.close();
                } catch (Throwable t) { served = "failed " + t; }
            }
        };
        other2.start();
        StreamConnection c = (StreamConnection) Connector.open(line);
        DataOutputStream o = c.openDataOutputStream();
        o.writeUTF("hello by radio");
        o.flush();
        InputStream in = c.openInputStream();
        int answer = in.read();
        int end = in.read();
        other2.join();
        check("bt.serial", line != null && line.startsWith("btspp://0A0B0C0D0E0F:") && answer == 42 && end == -1 && served.equals("hello by radio from 0A0B0C0D0E0F"));
        c.close();
        port.close();
        String plain = "none";
        try { RemoteDevice.getRemoteDevice(Connector.open("socket://echo:7")); } catch (IllegalArgumentException x) { plain = "refused"; }
        check("bt.not", plain.equals("refused"));
    }
    void viewfinder() throws Exception {
        Player p = Manager.createPlayer("capture://video");
        p.realize();
        VideoControl v = (VideoControl) p.getControl("VideoControl");
        v.initDisplayMode(VideoControl.USE_DIRECT_VIDEO, screen);
        v.setDisplayLocation(8, 4);
        v.setDisplaySize(16, 12);
        v.setVisible(true);
        p.start();
    }

    void sockets() throws Exception {
        SocketConnection c = (SocketConnection) Connector.open("socket://echo:7");
        check("socket.info", "echo".equals(c.getAddress()) && c.getPort() == 7 && c.getLocalPort() == 50000 && "127.0.0.1".equals(c.getLocalAddress()));
        c.setSocketOption(SocketConnection.KEEPALIVE, 5);
        check("socket.option", c.getSocketOption(SocketConnection.KEEPALIVE) == 1 && c.getSocketOption(SocketConnection.RCVBUF) > 0);
        DataOutputStream out = c.openDataOutputStream();
        DataInputStream in = c.openDataInputStream();
        check("socket.idle", in.available() == 0);
        out.writeInt(0x0A0B0C0D);
        out.writeUTF("h\u00e9llo w\u00f6rld");
        out.writeLong(-2L);
        out.write(new byte[] { 1, 2, 3, 4, 5, 6, 7 });
        check("socket.int", in.readInt() == 0x0A0B0C0D);
        check("socket.utf", "h\u00e9llo w\u00f6rld".equals(in.readUTF()));
        check("socket.long", in.readLong() == -2L);
        byte[] seven = new byte[7];
        in.readFully(seven);
        check("socket.fully", seven[0] == 1 && seven[6] == 7);
        out.write("line \u00e9ne\n".getBytes("UTF-8"));
        InputStreamReader r = new InputStreamReader(c.openInputStream(), "UTF-8");
        StringBuffer line = new StringBuffer();
        for (int ch = r.read(); ch != '\n' && ch >= 0; ch = r.read()) line.append((char) ch);
        check("socket.reader", "line \u00e9ne".equals(line.toString()));
        out.write(new byte[] { 9, 8, 7, 6 });
        InputStream raw = c.openInputStream();
        byte[] some = new byte[16];
        int n = raw.read(some);
        check("socket.partial", n >= 1 && n <= 4 && some[0] == 9);
        while (n < 4) n += raw.read(some, n, 16 - n);
        check("socket.rest", some[3] == 6);
        c.close();
        check("socket.closed", raw.read() == -1);

        final ServerSocketConnection server = (ServerSocketConnection) Connector.open("socket://:9000");
        check("server.port", server.getLocalPort() == 9000);
        new Thread() {
            public void run() {
                try {
                    StreamConnection s = server.acceptAndOpen();
                    int v = s.openDataInputStream().readInt();
                    s.openDataOutputStream().writeInt(v + 1);
                    s.close();
                } catch (Throwable t) { fail("server", t); }
            }
        }.start();
        SocketConnection k = (SocketConnection) Connector.open("socket://localhost:9000");
        k.openDataOutputStream().writeInt(41);
        DataInputStream ki = k.openDataInputStream();
        check("server.answer", ki.readInt() == 42);
        check("server.end", ki.read() == -1);
        boolean refused = false;
        try { Connector.open("socket://gone:1"); } catch (Exception e) { refused = e instanceof IOException; }
        check("socket.refused", refused);
        boolean bad = false;
        try { Connector.open("socket://echo"); } catch (IllegalArgumentException e) { bad = true; }
        check("socket.port", bad);
    }

    // tests/emulator/class_library.py puts the game aside at 1.5 s and brings it back at 2.5 s.
    void aside() throws Exception {
        long end = System.currentTimeMillis() + 4000;
        while (System.currentTimeMillis() < end && starts < 2) Thread.sleep(50);
        Thread.sleep(200);
        check("aside.pause", pauses == 1);
        check("aside.start", starts == 2);
        check("aside.hide", hides == 1);
        check("aside.show", shows == 2);
        check("canvas.size", sizes == 1 && sizedTo == 64 * 1000 + 64);
        screen.setFullScreenMode(true);
        Thread.sleep(100);
        check("canvas.full", sizes == 2);
    }

    static class Screen extends Canvas {
        public void paint(Graphics g) { }
        public void showNotify() { shows++; }
        public void hideNotify() { hides++; }
        public void sizeChanged(int w, int h) { sizes++; sizedTo = w * 1000 + h; }
    }
}
