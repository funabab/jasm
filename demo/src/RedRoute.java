import javax.microedition.lcdui.*;
import javax.microedition.lcdui.game.GameCanvas;
import javax.microedition.media.*;
import javax.microedition.midlet.MIDlet;
import javax.microedition.rms.RecordStore;
import java.io.DataInputStream;
import java.util.Random;

/** Red Route: carry parcels down the coast road before the light goes. Plays itself until a key is pressed. */
public class RedRoute extends MIDlet {
    private Road road;
    protected void startApp() {
        if (road == null) { road = new Road(this); Display.getDisplay(this).setCurrent(road); new Thread(road).start(); }
    }
    protected void pauseApp() { }
    protected void destroyApp(boolean now) { road.running = false; }
}

final class Road extends GameCanvas implements Runnable {
    // Fixed point: 8 bits. The road is a ring of segments, each with a bend and a height.
    static final int SEG = 512, LEN = 200, SEE = 90, CAM = 1000, DEPTH = 215, WIDE = 2000, STEPS = 14;
    static final int CAR = 0, TRUCK = 3, PALM = 4, SIGN = 5, ROCK = 6, LAMP = 7, CRATE = 8;
    static final int[] BIG = {1900, 1900, 1900, 2300, 3700, 2400, 2000, 1500, 900};
    boolean running = true;
    private final MIDlet app;
    private final Random dice = new Random(20081);
    private final int[] bend = new int[SEG], high = new int[SEG], prop = new int[SEG], propAt = new int[SEG];
    private final Image[] art = new Image[9];
    private final int[][] sx = new int[9][STEPS], sw = new int[9][STEPS], sh = new int[9][STEPS];
    private Image bike, sky, red, route, digits;
    private final int[] carZ = new int[12], carX = new int[12], carV = new int[12], carKind = new int[12];
    private final int[] boxZ = new int[5], boxX = new int[5];
    private final int[] px = new int[SEE + 1], py = new int[SEE + 1], pw = new int[SEE + 1], clip = new int[SEE + 1];
    private int z, x, speed, lean, sway, turn, time, score, best, hit, gain, frame, left;
    private boolean auto = true, over;
    private int w, h, soundOn;
    private Player tune;

    Road(MIDlet m) { super(false); app = m; setFullScreenMode(true); }

    private void load() throws Exception {
        String[] n = {"car0", "car1", "car2", "truck", "palm", "sign", "rock", "lamp", "crate"};
        DataInputStream in = new DataInputStream(getClass().getResourceAsStream("/sizes"));
        for (int i = 0; i < 9; i++) {
            art[i] = Image.createImage("/" + n[i] + ".png");
            for (int k = 0; k < STEPS; k++) { sx[i][k] = in.readUnsignedShort(); sw[i][k] = in.readUnsignedByte(); sh[i][k] = in.readUnsignedByte(); }
        }
        in.close();
        bike = Image.createImage("/bike.png"); sky = Image.createImage("/sky.png");
        red = Image.createImage("/red.png"); route = Image.createImage("/route.png"); digits = Image.createImage("/digits.png");
        // Bends and hills that meet up again after one lap.
        for (int i = 0; i < SEG; i++) {
            double a = i * 2 * Math.PI / SEG;
            bend[i] = (int) (56 * Math.sin(a * 5) * Math.sin(a * 2 + 1) + 30 * Math.sin(a * 9));
            high[i] = (int) (1100 * Math.sin(a * 4) + 420 * Math.sin(a * 11 + 2));
            prop[i] = -1;
            int k = i % 16;
            if (Math.abs(bend[i]) > 44 && i % 5 == 0) { prop[i] = SIGN; propAt[i] = bend[i] > 0 ? -1500 : 1500; }
            else if (k == 0) { prop[i] = LAMP; propAt[i] = -1230; }
            else if (i % 3 == 1) { prop[i] = PALM; propAt[i] = (dice.nextInt(2) * 2 - 1) * (1500 + dice.nextInt(1700)); }
            else if (i % 7 == 3) { prop[i] = ROCK; propAt[i] = (dice.nextInt(2) * 2 - 1) * (1350 + dice.nextInt(1500)); }
        }
        try {
            RecordStore r = RecordStore.openRecordStore("best", true);
            if (r.getNumRecords() > 0) best = Integer.parseInt(new String(r.getRecord(1)));
            r.closeRecordStore();
        } catch (Exception e) { }
        try { tune = Manager.createPlayer(getClass().getResourceAsStream("/route.mid"), "audio/midi"); tune.setLoopCount(-1); tune.start(); } catch (Exception e) { }
    }

    private void begin(boolean self) {
        auto = self; over = false; score = 0; time = 45 * 30; speed = self ? 150 : 60; x = 0; hit = 0; left = 0;
        for (int i = 0; i < carZ.length; i++) place(i, (12 + i * 38) * LEN);
        for (int i = 0; i < boxZ.length; i++) { boxZ[i] = wrap(z + (24 + i * 34) * LEN); boxX[i] = lane(); }
    }
    private int lane() { return (dice.nextInt(3) - 1) * 620; }
    private void place(int i, int ahead) { carZ[i] = wrap(z + ahead); carX[i] = lane(); carKind[i] = dice.nextInt(5) == 0 ? TRUCK : dice.nextInt(3); carV[i] = 62 + dice.nextInt(44); }
    private static int wrap(int v) { int m = SEG * LEN; v %= m; return v < 0 ? v + m : v; }

    public void run() {
        w = getWidth(); h = getHeight();
        try { load(); } catch (Exception e) { e.printStackTrace(); app.notifyDestroyed(); return; }
        begin(true);
        long due = System.currentTimeMillis();
        while (running) {
            step(); draw(getGraphics()); flushGraphics();
            due += 33;
            long rest = due - System.currentTimeMillis();
            if (rest < -200) due = System.currentTimeMillis();
            try { Thread.sleep(rest > 1 ? rest : 1); } catch (InterruptedException e) { }
        }
    }

    protected void keyPressed(int code) {
        if (auto || over) { if (!over || left <= 0) begin(false); return; }
    }
    protected void pointerPressed(int a, int b) { turn = a < w / 3 ? -1 : a > w * 2 / 3 ? 1 : 0; keyPressed(0); }
    protected void pointerReleased(int a, int b) { turn = 0; }

    private void step() {
        frame++;
        int keys = getKeyStates(), go = turn;
        if ((keys & LEFT_PRESSED) != 0) go = -1;
        if ((keys & RIGHT_PRESSED) != 0) go = 1;
        boolean brake = (keys & DOWN_PRESSED) != 0;
        int top = (keys & (UP_PRESSED | FIRE_PRESSED)) != 0 ? 250 : 215;
        if (over) { go = 0; top = 0; if (left > 0) left--; }
        if (auto) go = steer();
        int here = z / LEN;
        speed += speed < top ? 3 : -4;
        if (brake) speed -= 7;
        if (Math.abs(x) > 1080 && speed > 90) speed -= 9;
        if (speed < 0) speed = 0;
        z = wrap(z + speed);
        // Bends push outwards; leaning answers over a few frames, as weight does.
        lean += (go * 256 - lean) / 5;
        x += lean * speed / 1100 - bend[here] * speed / 900;
        if (x < -1500) x = -1500; if (x > 1500) x = 1500;
        sway = wrapSky(sway + bend[here] * speed);
        if (hit > 0) hit--;
        if (gain > 0) gain--;
        for (int i = 0; i < carZ.length; i++) {
            carZ[i] = wrap(carZ[i] + carV[i]);
            int d = wrap(carZ[i] - z);
            if (d > SEG * LEN - 6 * LEN) { place(i, (SEE + dice.nextInt(60)) * LEN); continue; }
            if (d < 420 + speed && d > 200 && Math.abs(carX[i] - x) < (carKind[i] == TRUCK ? 480 : 400) && hit == 0) { speed = 24; hit = 40; if (!auto) time -= 60; }
        }
        for (int i = 0; i < boxZ.length; i++) {
            int d = wrap(boxZ[i] - z);
            if (d < 420 + speed && Math.abs(boxX[i] - x) < 380) { gain = 24; score += 100; if (!auto) time += 75; boxZ[i] = wrap(z + (SEE + 10 + dice.nextInt(60)) * LEN); boxX[i] = lane(); }
            else if (d > SEG * LEN - 4 * LEN) { boxZ[i] = wrap(z + (SEE + 10 + dice.nextInt(60)) * LEN); boxX[i] = lane(); }
        }
        if (!auto && !over) {
            score += speed / 60;
            if (--time <= 0) { over = true; left = 45; if (score > best) { best = score; keep(); } }
        }
        if (over && left <= 0 && frame % 400 == 0) begin(true);
    }
    /** The rider of the attract mode: takes the lane with a parcel, unless a car is in it. */
    private int steer() {
        int want = x, near = 40 * LEN;
        for (int i = 0; i < boxZ.length; i++) { int d = wrap(boxZ[i] - z); if (d < near) { near = d; want = boxX[i]; } }
        for (int i = 0; i < carZ.length; i++) {
            int d = wrap(carZ[i] - z);
            if (d < 17 * LEN && Math.abs(carX[i] - want) < 560) want = carX[i] > 0 ? carX[i] - 760 : carX[i] + 760;
        }
        int off = want - x + bend[z / LEN] * 7;
        return off > 90 ? 1 : off < -90 ? -1 : 0;
    }
    private int wrapSky(int v) { int m = 480 * 2600; v %= m; return v < 0 ? v + m : v; }
    private void keep() {
        try {
            RecordStore r = RecordStore.openRecordStore("best", true); byte[] b = String.valueOf(best).getBytes();
            if (r.getNumRecords() > 0) r.setRecord(1, b, 0, b.length); else r.addRecord(b, 0, b.length);
            r.closeRecordStore();
        } catch (Exception e) { }
    }

    private void draw(Graphics g) {
        int here = z / LEN, part = z % LEN, level = high[here] + (high[(here + 1) % SEG] - high[here]) * part / LEN + CAM;
        int horizon = h * 44 / 100, half = w / 2, slope = (high[(here + 12) % SEG] - high[here]) / 80;
        // Sky, with the hills at the horizon. It turns with the road.
        int s = sway / 2600, top = horizon - 146 + slope;
        g.setColor(0x2c1a4a); g.fillRect(0, 0, w, h);
        for (int a = -s; a < w; a += 480) g.drawImage(sky, a, top, Graphics.TOP | Graphics.LEFT);
        g.setColor(0xc86a4c); g.fillRect(0, top + 150, w, h);
        // Project the road, near to far.
        int cx = -(bend[here] * part / LEN), off = 0, floor = h;
        for (int i = 0; i <= SEE; i++) {
            int k = (here + i) % SEG, dz = i * LEN - part; if (dz < 60) dz = 60;
            int scale = DEPTH * 1024 / dz;
            px[i] = half + ((off / 13 - x) * scale >> 10); py[i] = horizon + ((level - high[k]) * scale >> 10); pw[i] = WIDE / 2 * scale >> 10;
            off += cx; cx += bend[k];
            clip[i] = floor; if (py[i] < floor) floor = py[i];
        }
        floor = h;
        for (int i = 1; i <= SEE; i++) {
            if (py[i] >= floor) continue;
            boolean light = ((here + i) / 3 & 1) == 0; int fog = i * 5 / SEE;
            int sand = mix(light ? 0xd98a5a : 0xcc7a50, fog), kerb = light ? 0xe8283a : mix(0xfff0e4, fog), tar = mix(light ? 0x4c4458 : 0x463e52, fog);
            int y0 = py[i - 1], y1 = py[i], from = Math.min(y0, floor) - 1;
            for (int y = from; y >= y1; y--) {
                int t = y0 == y1 ? 0 : (y0 - y) * 256 / (y0 - y1), mx = px[i - 1] + ((px[i] - px[i - 1]) * t >> 8), mw = pw[i - 1] + ((pw[i] - pw[i - 1]) * t >> 8), e = mw / 11 + 1, m = mw / 44;
                g.setColor(sand); g.drawLine(0, y, w, y);
                g.setColor(kerb); g.drawLine(mx - mw - e, y, mx + mw + e, y);
                g.setColor(tar); g.drawLine(mx - mw, y, mx + mw, y);
                if (light && mw > 14) { g.setColor(mix(0xffe6cc, fog)); int q = mw * 31 / 100; g.drawLine(mx - q - m, y, mx - q + m, y); g.drawLine(mx + q - m, y, mx + q + m, y); }
            }
            floor = y1;
        }
        // Things on and beside it, far to near, hidden by hills in front of them.
        for (int i = SEE - 1; i > 1; i--) {
            int k = (here + i) % SEG;
            if (prop[k] >= 0) thing(g, prop[k], i, 0, propAt[k]);
            for (int c = 0; c < boxZ.length; c++) if (boxZ[c] / LEN == k) thing(g, CRATE, i, boxZ[c] % LEN, boxX[c]);
            for (int c = 0; c < carZ.length; c++) if (carZ[c] / LEN == k) thing(g, carKind[c], i, carZ[c] % LEN, carX[c]);
        }
        int pose = 2 + (lean > 170 ? 2 : lean > 60 ? 1 : lean < -170 ? -2 : lean < -60 ? -1 : 0), by = h - 104 + (speed > 40 ? frame / 2 & 1 : 0) + (hit > 24 ? -((hit - 24) * (40 - hit)) / 5 : 0);
        g.setColor(0x2e2638); g.fillArc(half - 26, h - 30, 52, 12, 0, 360);
        if (hit == 0 || (hit & 2) == 0) g.drawRegion(bike, pose * 60, 0, 60, 84, 0, half - 30, by, Graphics.TOP | Graphics.LEFT);
        hud(g);
    }
    private static int mix(int c, int fog) {
        int r = c >> 16, a = c >> 8 & 255, b = c & 255; fog *= 26;
        return r + ((226 - r) * fog >> 8) << 16 | a + ((116 - a) * fog >> 8) << 8 | b + ((104 - b) * fog >> 8);
    }
    private void thing(Graphics g, int kind, int i, int part, int at) {
        int t = part * 256 / LEN, mx = px[i] + ((px[i + 1] - px[i]) * t >> 8), my = py[i] + ((py[i + 1] - py[i]) * t >> 8), mw = pw[i] + ((pw[i + 1] - pw[i]) * t >> 8);
        int want = BIG[kind] * mw / WIDE, k = 0;
        while (k < STEPS - 1 && sw[kind][k] > want) k++;
        if (k > 0 && want - sw[kind][k] > sw[kind][k - 1] - want) k--;
        int ww = sw[kind][k], hh = sh[kind][k], y = my - hh, show = Math.min(hh, clip[i] - y);
        int l = mx + at * mw / 1000 - ww / 2;
        if (kind == CRATE) y -= (frame / 3 & 3) == 3 ? 1 : frame / 3 & 3;
        if (show <= 0 || l > w || l + ww < 0) return;
        g.drawRegion(art[kind], sx[kind][k], 0, ww, show, 0, l, y, Graphics.TOP | Graphics.LEFT);
    }
    private void number(Graphics g, int n, int right, int y, int least) {
        int dw = digits.getWidth() / 10;
        for (int i = 0; i < least || n > 0; i++, n /= 10) { right -= dw; g.drawRegion(digits, n % 10 * dw, 0, dw, digits.getHeight(), 0, right, y, Graphics.TOP | Graphics.LEFT); }
    }
    private void hud(Graphics g) {
        g.setFont(Font.getFont(Font.FACE_SYSTEM, Font.STYLE_BOLD, Font.SIZE_SMALL));
        if (auto || over) {
            int y = h / 9;
            if (over) { say(g, "TIME IS UP", y - 12); }
            g.drawImage(red, w / 2, y, Graphics.TOP | Graphics.HCENTER); g.drawImage(route, w / 2, y + red.getHeight() - 7, Graphics.TOP | Graphics.HCENTER);
            if (over) { number(g, score, w / 2 + 34, y + 96, 5); }
            if (frame / 14 % 3 != 0) say(g, over ? "Press a key to ride again" : "Press a key to ride", h - 14 - g.getFont().getHeight());
            return;
        }
        number(g, score, w - 5, 5, 5); number(g, (time + 29) / 30, 44, 5, 2);
        g.setColor(time < 300 && frame / 5 % 2 == 0 ? 0xffffff : 0xe8283a); g.fillRect(6, 26, Math.min(w - 12, time * (w - 12) / 1800), 3);
        if (gain > 0) say(g, "Parcel! +2.5 s", 40 + gain / 3);
    }
    private void say(Graphics g, String s, int y) {
        g.setColor(0x3a0a24);
        for (int i = 0; i < 9; i++) if (i != 4) g.drawString(s, w / 2 + i % 3 - 1, y + i / 3 - 1, Graphics.TOP | Graphics.HCENTER);
        g.setColor(0xffffff); g.drawString(s, w / 2, y, Graphics.TOP | Graphics.HCENTER);
    }
}
