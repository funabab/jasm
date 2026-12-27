// Measures an emulator from the inside, with nothing but what every one of them has: CLDC 1.1 and
// MIDP 2.0. The same JAR runs in all of them (docs/benchmarks.md). Each test does a fixed piece of
// work over and over; what counts is how many pieces fit into a second of the phone's own clock.
// A test warms up for as long as it is measured, because many emulators compile while they run,
// and the better of two measurements is kept. Every piece of work has a known answer, so an
// emulator that skips or miscounts something is caught.
// Prints `BENCH name pieces-a-second ok|WRONG` and shows the same on its screen.
// Built by tests/emulator/class_library.py --bench. Attribute `Bench-Millis` sets the length of a measurement,
// `Bench-Only` names the one test to run.
import java.util.Hashtable;
import java.util.Vector;
import javax.microedition.lcdui.Display;
import javax.microedition.lcdui.Font;
import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;
import javax.microedition.lcdui.game.GameCanvas;
import javax.microedition.lcdui.game.Sprite;
import javax.microedition.midlet.MIDlet;

public class Bench extends MIDlet implements Runnable {
    static final String[] NAMES = { "ints", "arrays", "calls", "objects", "longs", "floats", "strings", "fill", "sprites", "turned", "pixels", "text", "scene" };
    static final int W = 240, H = 320;
    Screen screen;
    int millis = 1000;
    String only;
    boolean begun;

    static final class Screen extends GameCanvas {
        Screen() { super(false); setFullScreenMode(true); }
        Graphics pen() { return getGraphics(); }
    }
    static class Shape {
        int side;
        Shape(int s) { side = s; }
        int area(int k) { return side + k; }
    }
    static final class Box extends Shape {
        Box(int s) { super(s); }
        int area(int k) { return side * k; }
    }
    static final class Node {
        Node next; int v;
        Node(Node n, int x) { next = n; v = x; }
    }

    public void startApp() {
        if (begun) return;
        begun = true;
        String s = getAppProperty("Bench-Millis");
        if (s != null) millis = Integer.parseInt(s.trim());
        only = getAppProperty("Bench-Only");
        if (only != null && only.length() == 0) only = null;
        screen = new Screen();
        Display.getDisplay(this).setCurrent(screen);
        new Thread(this).start();
    }
    public void pauseApp() { }
    public void destroyApp(boolean now) { }

    // ---- computing ----
    static int ints() {
        int x = 12345, y = 0;
        for (int i = 0; i < 20000; i++) {
            x = x * 1103515245 + 12345;
            y += (x >>> 16) & 1023;
            if ((x & 64) != 0) y ^= i; else y -= i >> 2;
        }
        return y;
    }
    static final boolean[] SIEVE = new boolean[8192];
    static final byte[] FROM = new byte[4096];
    static final int[] TO = new int[4096];
    static int arrays() {
        boolean[] s = SIEVE;
        for (int i = 0; i < s.length; i++) s[i] = true;
        int n = 0;
        for (int i = 2; i < s.length; i++) if (s[i]) { n++; for (int k = i + i; k < s.length; k += i) s[k] = false; }
        for (int i = 0; i < FROM.length; i++) FROM[i] = (byte) (i * 7);
        for (int i = 0; i < TO.length; i++) TO[i] = (FROM[i] & 255) << 8 | FROM[TO.length - 1 - i] & 255;
        for (int i = 0; i < TO.length; i += 16) n += TO[i];
        return n;
    }
    static int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
    static final Shape[] SHAPES = { new Shape(3), new Box(4), new Shape(5), new Box(6) };
    static int calls() {
        int n = fib(16);
        for (int i = 0; i < 4000; i++) n += SHAPES[i & 3].area(i & 15);
        return n;
    }
    static int objects() {
        int n = 0;
        for (int k = 0; k < 20; k++) {
            Node list = null;
            for (int i = 0; i < 100; i++) list = new Node(list, i);
            int[] a = new int[64];
            for (Node p = list; p != null; p = p.next) a[p.v & 63] += p.v;
            n += a[7] + a[40];
        }
        return n;
    }
    // Multiplies 3 by 3 matrices of 16.16 fixed point, which is how games did 3D.
    static final int[] A = { 65536, 1000, 2000, -1000, 65000, 300, -2000, -300, 65400 }, B = new int[9], C = new int[9];
    static int longs() {
        for (int i = 0; i < 9; i++) B[i] = A[i];
        for (int t = 0; t < 60; t++) {
            for (int r = 0; r < 3; r++) for (int c = 0; c < 3; c++) {
                long s = 0;
                for (int k = 0; k < 3; k++) s += (long) B[r * 3 + k] * A[k * 3 + c];
                C[r * 3 + c] = (int) (s >> 16);
            }
            for (int i = 0; i < 9; i++) B[i] = C[i];
        }
        int n = 0;
        for (int i = 0; i < 9; i++) n += B[i];
        return n;
    }
    static int floats() {
        float x = 0.5f, y = 0.25f, s = 0;
        for (int i = 0; i < 4000; i++) {
            float t = x * x - y * y + 0.1f;
            y = 2 * x * y + 0.2f;
            x = t;
            if (x > 2 || x < -2) { x = 0.5f; y = 0.25f; }
            s += x + (i & 7) * 0.125f;
        }
        return (int) (s * 16);
    }
    static int strings() {
        Hashtable t = new Hashtable();
        Vector v = new Vector();
        for (int i = 0; i < 40; i++) {
            String k = new StringBuffer().append("item").append(i).toString();
            t.put(k, new Integer(i));
            v.addElement(k);
        }
        int n = 0;
        for (int i = 0; i < v.size(); i++) {
            String k = (String) v.elementAt(i);
            n += ((Integer) t.get(k)).intValue() * k.length() + k.charAt(k.length() - 1) + k.indexOf('m') + k.substring(4).hashCode();
        }
        return n;
    }

    // ---- drawing ----
    Image paper, ball, tile;
    Graphics pen;
    int[] dots = new int[64 * 64], one = new int[1];
    void prepare() {
        paper = Image.createImage(W, H);
        pen = paper.getGraphics();
        int[] p = new int[32 * 32];
        for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++) {
            int d = (x - 16) * (x - 16) + (y - 16) * (y - 16);
            p[y * 32 + x] = d > 225 ? 0 : 0xFF000000 | (255 - d) << 16 | x * 8 << 8 | y * 8;
        }
        ball = Image.createRGBImage(p, 32, 32, true);
        for (int i = 0; i < p.length; i++) p[i] = 0xFF204060 + (i % 31) * 3;
        tile = Image.createRGBImage(p, 32, 32, false);
        for (int i = 0; i < dots.length; i++) dots[i] = (i % 3 == 0 ? 0x80FF8000 : 0xFF0040C0) + (i & 63);
    }
    // One dot read back: whoever only wrote the drawing down has to do it now.
    int dot(int x, int y) { paper.getRGB(one, 0, 1, x, y, 1, 1); return one[0] & 0xF0F0F0; }
    int fill() {
        for (int i = 0; i < 40; i++) { pen.setColor(0x102030 + i * 0x010203); pen.fillRect(i * 3, i * 4, 100, 120); }
        for (int i = 0; i < 40; i++) { pen.setColor(0xF0F0F0); pen.drawLine(0, i * 8, W - 1, H - 1 - i * 8); }
        pen.setColor(0xF08020);
        pen.fillRect(10, 10, 4, 4);
        return dot(11, 11);
    }
    int sprites() {
        for (int i = 0; i < 100; i++) pen.drawImage(ball, i * 37 % 208, i * 53 % 288, Graphics.TOP | Graphics.LEFT);
        pen.drawImage(ball, 100, 100, Graphics.TOP | Graphics.LEFT);
        return dot(116, 116);
    }
    int turned() {
        for (int i = 0; i < 100; i++) pen.drawRegion(ball, 0, 0, 32, 32, i & 7, i * 37 % 208, i * 53 % 288, Graphics.TOP | Graphics.LEFT);
        pen.drawRegion(ball, 0, 0, 32, 32, Sprite.TRANS_ROT180, 100, 100, Graphics.TOP | Graphics.LEFT);
        return dot(115, 115);
    }
    int pixels() {
        for (int i = 0; i < 20; i++) pen.drawRGB(dots, 0, 64, i * 37 % 176, i * 53 % 256, 64, 64, true);
        paper.getRGB(dots2, 0, 64, 20, 20, 64, 64);
        pen.drawRGB(dots, 0, 64, 0, 0, 64, 64, false);
        return dot(1, 0);
    }
    final int[] dots2 = new int[64 * 64];
    int text() {
        pen.setFont(Font.getFont(Font.FACE_SYSTEM, Font.STYLE_PLAIN, Font.SIZE_SMALL));
        pen.setColor(0xFFFFFF);
        for (int i = 0; i < 20; i++) pen.drawString("Score 12345 Level 7", i, i * 14, Graphics.TOP | Graphics.LEFT);
        pen.setColor(0xF08020);
        pen.fillRect(10, 10, 4, 4);
        return dot(11, 11);
    }
    // What a game draws for each picture: tiles all over, forty figures, a line of text. Not on the
    // screen, because emulators hold a game back there to the pace of a phone.
    int turn;
    int scene() {
        turn++;
        for (int y = 0; y < H; y += 32) for (int x = -(turn & 31); x < W; x += 32) pen.drawImage(tile, x, y, Graphics.TOP | Graphics.LEFT);
        for (int i = 0; i < 40; i++) pen.drawRegion(ball, 0, 0, 32, 32, i & 3, (i * 37 + turn * (i & 3)) % 208, (i * 53 + turn) % 288, Graphics.TOP | Graphics.LEFT);
        pen.setColor(0xFFFFFF);
        pen.drawString("Score 12345", 4, 4, Graphics.TOP | Graphics.LEFT);
        pen.setColor(0xF08020);
        pen.fillRect(10, 10, 4, 4);
        return dot(11, 11);
    }

    int piece(int test) {
        switch (test) {
            case 0: return ints();
            case 1: return arrays();
            case 2: return calls();
            case 3: return objects();
            case 4: return longs();
            case 5: return floats();
            case 6: return strings();
            case 7: return fill();
            case 8: return sprites();
            case 9: return turned();
            case 10: return pixels();
            case 11: return text();
            default: return scene();
        }
    }
    static final int[] ANSWERS = { -14723427, 7898372, 104987, 2360, -91110, 31377, 55455, 0xF08020, 0xF08080, 0xF08080, 0x0040C0, 0xF08020, 0xF08020 };
    boolean right;
    int batch;
    /**
     * Pieces a second, in hundredths. The clock is read after a batch of pieces that takes a few
     * milliseconds, for reading it has a price of its own, and a different one everywhere.
     */
    long rate(int test, int ms) {
        long from = System.currentTimeMillis(), was = from, now;
        int n = 0;
        do {
            for (int i = 0; i < batch; i++) {
                int a = piece(test);
                if (a != ANSWERS[test]) { if (right) System.out.println(new StringBuffer().append("ANSWER ").append(NAMES[test]).append(' ').append(a).toString()); right = false; }
            }
            n += batch;
            now = System.currentTimeMillis();
            if (now - was < 4 && batch < 4096) batch *= 2;
            was = now;
        } while (now - from < ms);
        return n * 100000L / (now - from);
    }
    public void run() {
        String[] said = new String[NAMES.length];
        for (int t = 0; t < NAMES.length; t++) {
            String s;
            right = true;
            batch = 1;
            said[t] = "";
            if (only != null && !only.equals(NAMES[t])) continue;
            try {
                if (t >= 7 && pen == null) prepare();
                rate(t, millis);
                long a = rate(t, millis), b = rate(t, millis);
                if (b > a) a = b;
                s = new StringBuffer().append(NAMES[t]).append(' ').append(a / 100).append('.').append(a / 10 % 10).append(a % 10).append(right ? " ok" : " WRONG").toString();
            } catch (Throwable e) { s = new StringBuffer().append(NAMES[t]).append(" 0 ").append(e.toString()).toString(); }
            said[t] = s;
            System.out.println("BENCH ".concat(s));
            Graphics g = screen.pen();
            g.setColor(0);
            g.fillRect(0, 0, screen.getWidth(), screen.getHeight());
            g.setColor(0xFFFFFF);
            int step = g.getFont().getHeight();
            for (int i = 0; i <= t; i++) g.drawString(said[i], 2, 2 + i * step, Graphics.TOP | Graphics.LEFT);
            screen.flushGraphics();
            try { Thread.sleep(50); } catch (InterruptedException e) { }
        }
        System.out.println("BENCH done");
    }
}
