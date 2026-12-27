// A MIDlet for trying a real host: the browser (tests/browser/host-requests.ts) or the macOS player. It uses
// what the host says it has, by the properties `probe.files`, `probe.camera`, `probe.http` (an
// address that answers "hello from the test server") and `probe.socket` (host:port of a server
// that sends back what it gets). Each check prints `ok NAME` or `FAIL NAME`, then `done`.
// With a camera it ends looking through it. Built by tests/emulator/class_library.py --probe.
import java.io.DataInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Enumeration;
import javax.microedition.io.Connector;
import javax.microedition.io.HttpConnection;
import javax.microedition.io.ServerSocketConnection;
import javax.microedition.io.StreamConnection;
import javax.microedition.io.file.FileConnection;
import javax.microedition.io.file.FileSystemRegistry;
import javax.microedition.lcdui.Canvas;
import javax.microedition.lcdui.Display;
import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;
import javax.microedition.lcdui.ImageItem;
import javax.microedition.media.Manager;
import javax.microedition.media.Player;
import javax.microedition.media.control.VideoControl;
import javax.microedition.midlet.MIDlet;

public class Probe extends MIDlet implements Runnable {
    boolean begun;
    Canvas screen;
    static void check(String name, boolean good) { System.out.println((good ? "ok " : "FAIL ") + name); }
    static void fail(String name, Throwable t) { System.out.println("FAIL " + name + " " + t); }
    public void startApp() {
        if (begun) return;
        begun = true;
        screen = new Canvas() { public void paint(Graphics g) { g.setColor(0x203040); g.fillRect(0, 0, getWidth(), getHeight()); } };
        Display.getDisplay(this).setCurrent(screen);
        new Thread(this).start();
    }
    public void pauseApp() { }
    public void destroyApp(boolean now) { }
    static boolean has(String name) { String v = System.getProperty(name); return v != null && v.length() > 0; }
    public void run() {
        boolean camera = has("probe.camera");
        if (has("probe.files")) try { files(); } catch (Throwable t) { fail("files", t); }
        if (has("probe.http")) try { web(System.getProperty("probe.http")); } catch (Throwable t) { fail("web", t); }
        if (has("probe.socket")) try { socket(System.getProperty("probe.socket")); } catch (Throwable t) { fail("socket", t); }
        if (camera) try { camera(); } catch (Throwable t) { fail("camera", t); }
        System.out.println("done");
        if (!camera) notifyDestroyed();
    }

    static String text(InputStream in) throws Exception {
        StringBuffer s = new StringBuffer();
        for (int c = in.read(); c >= 0; c = in.read()) s.append((char) c);
        in.close();
        return s.toString();
    }
    static boolean lists(FileConnection dir, String name) throws Exception {
        for (Enumeration e = dir.list(); e.hasMoreElements();) if (name.equals(e.nextElement())) return true;
        return false;
    }
    void files() throws Exception {
        boolean root = false;
        for (Enumeration e = FileSystemRegistry.listRoots(); e.hasMoreElements();) root |= "c:/".equals(e.nextElement());
        check("files.roots", root && "1.0".equals(System.getProperty("microedition.io.file.FileConnection.version")));
        FileConnection dir = (FileConnection) Connector.open("file:///c:/probe/");
        if (!dir.exists()) dir.mkdir();
        check("files.folder", dir.exists() && dir.isDirectory());
        FileConnection f = (FileConnection) Connector.open("file:///c:/probe/one.txt");
        if (f.exists()) f.delete();
        FileConnection old = (FileConnection) Connector.open("file:///c:/probe/two.txt");
        if (old.exists()) old.delete();
        old.close();
        f.create();
        OutputStream o = f.openOutputStream();
        o.write("hello files".getBytes());
        o.close();
        check("files.write", f.exists() && !f.isDirectory() && f.fileSize() == 11 && "hello files".equals(text(f.openInputStream())));
        o = f.openOutputStream(f.fileSize());
        o.write('!');
        o.close();
        check("files.append", f.fileSize() == 12 && "hello files!".equals(text(f.openInputStream())) && f.lastModified() > 0);
        check("files.list", lists(dir, "one.txt") && dir.directorySize(false) == 12);
        f.rename("two.txt");
        check("files.rename", f.exists() && lists(dir, "two.txt") && !lists(dir, "one.txt") && "two.txt".equals(f.getName()));
        f.truncate(5);
        check("files.truncate", f.fileSize() == 5 && "hello".equals(text(f.openInputStream())));
        check("files.room", f.availableSize() > 0 && f.totalSize() >= f.availableSize());
        f.close();
        // What was written is there for whoever opens it next.
        FileConnection again = (FileConnection) Connector.open("file:///c:/probe/two.txt", Connector.READ);
        check("files.again", again.exists() && "hello".equals(text(again.openInputStream())));
        again.close();
        String full = "none";
        try { dir.delete(); } catch (Exception e) { if (e instanceof java.io.IOException) full = "refused"; }
        check("files.full", full.equals("refused") && dir.exists());
        f = (FileConnection) Connector.open("file:///c:/probe/two.txt");
        f.delete();
        check("files.delete", !f.exists() && !lists(dir, "two.txt"));
        dir.delete();
        check("files.gone", !dir.exists());
    }
    void web(String url) throws Exception {
        HttpConnection c = (HttpConnection) Connector.open(url);
        check("web.get", c.getResponseCode() == 200 && text(c.openInputStream()).startsWith("hello from the test server"));
        c.close();
        c = (HttpConnection) Connector.open(url);
        c.setRequestMethod("POST");
        c.setRequestProperty("X-Probe", "yes");
        OutputStream o = c.openOutputStream();
        o.write("posted".getBytes());
        o.close();
        String back = text(c.openInputStream());
        check("web.post", c.getResponseCode() == 200 && back.indexOf("POST") >= 0 && back.indexOf("posted") >= 0 && back.indexOf("x-probe: yes") >= 0 && c.getHeaderField("content-type") != null);
        c.close();
        HttpConnection none = (HttpConnection) Connector.open(url + "missing");
        check("web.missing", none.getResponseCode() == 404);
        none.close();
    }
    void socket(String where) throws Exception {
        StreamConnection c = (StreamConnection) Connector.open("socket://" + where);
        OutputStream o = c.openOutputStream();
        DataInputStream in = c.openDataInputStream();
        o.write("ping one\n".getBytes());
        o.flush();
        byte[] b = new byte[9];
        in.readFully(b);
        o.write("two\n".getBytes());
        byte[] d = new byte[4];
        in.readFully(d);
        check("socket.echo", "ping one\n".equals(new String(b)) && "two\n".equals(new String(d)));
        c.close();
        String refused = "none";
        try { Connector.open("socket://127.0.0.1:1"); } catch (Exception e) { if (e instanceof java.io.IOException) refused = "refused"; }
        check("socket.refused", refused.equals("refused"));
        // A server of the game's own, on a port the host picks, called from the same game.
        final ServerSocketConnection server = (ServerSocketConnection) Connector.open("socket://:0");
        int port = server.getLocalPort();
        Thread far = new Thread() {
            public void run() {
                try {
                    StreamConnection s = server.acceptAndOpen();
                    int x = s.openInputStream().read();
                    OutputStream back = s.openOutputStream();
                    back.write(x + 1);
                    back.close();
                    s.close();
                } catch (Throwable t) { fail("socket.server", t); }
            }
        };
        far.start();
        StreamConnection near = (StreamConnection) Connector.open("socket://127.0.0.1:" + port);
        OutputStream out = near.openOutputStream();
        out.write(41);
        out.flush();
        InputStream from = near.openInputStream();
        int got = from.read(), end = from.read();
        far.join();
        check("socket.server", port > 0 && got == 42 && end == -1);
        near.close();
        server.close();
    }
    /** How many different colours the picture has among the pixels looked at. */
    static int colours(Image im) {
        int w = im.getWidth(), h = im.getHeight(), n = 0;
        int[] px = new int[w * h], seen = new int[64];
        im.getRGB(px, 0, w, 0, 0, w, h);
        for (int i = 0; i < px.length && n < 64; i += 3) {
            boolean had = false;
            for (int k = 0; k < n; k++) had |= seen[k] == px[i];
            if (!had) seen[n++] = px[i];
        }
        return n;
    }
    void camera() throws Exception {
        check("camera.property", "true".equals(System.getProperty("supports.video.capture")));
        Player p = Manager.createPlayer("capture://video");
        p.realize();
        VideoControl v = (VideoControl) p.getControl("VideoControl");
        check("camera.source", v.getSourceWidth() > 0 && v.getSourceHeight() > 0);
        ImageItem item = (ImageItem) v.initDisplayMode(VideoControl.USE_GUI_PRIMITIVE, null);
        v.setDisplaySize(32, 24);
        p.start();
        int n = 0;
        for (int i = 0; i < 100 && n < 4; i++) { Thread.sleep(50); n = colours(item.getImage()); }
        check("camera.picture", n >= 4);
        byte[] png = v.getSnapshot(null);
        Image photo = Image.createImage(png, 0, png.length);
        check("camera.png", (png[0] & 255) == 0x89 && png[1] == 'P' && photo.getWidth() > 0 && photo.getWidth() <= 640 && colours(photo) >= 4);
        byte[] jpeg = v.getSnapshot("encoding=jpeg&width=160&height=120");
        Image small = Image.createImage(jpeg, 0, jpeg.length);
        check("camera.jpeg", (jpeg[0] & 255) == 0xFF && (jpeg[1] & 255) == 0xD8 && small.getWidth() == 160 && small.getHeight() == 120 && colours(small) >= 4);
        p.close();
        // And over the canvas, where it stays.
        p = Manager.createPlayer("capture://video");
        p.realize();
        v = (VideoControl) p.getControl("VideoControl");
        v.initDisplayMode(VideoControl.USE_DIRECT_VIDEO, screen);
        v.setDisplayLocation(20, 30);
        v.setDisplaySize(120, 90);
        p.start();
        check("camera.again", p.getState() == Player.STARTED);
    }
}
