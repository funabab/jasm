import javax.microedition.lcdui.*;
import javax.microedition.lcdui.game.GameCanvas;
import javax.microedition.media.*;
import javax.microedition.midlet.MIDlet;
import javax.microedition.rms.RecordStore;
import java.io.DataInputStream;
import java.util.Random;

public class RedRoute extends MIDlet {
    private Road road;
    protected void startApp() {
        if (road == null) { road = new Road(this); Display.getDisplay(this).setCurrent(road); new Thread(road).start(); }
    }
    protected void pauseApp() { }
    protected void destroyApp(boolean now) { road.running = false; }
}

final class Road extends GameCanvas implements Runnable {
    static final int SEGMENTS = 512, SEGMENT_LENGTH = 200, SEGMENTS_AHEAD = 90, CAMERA_HEIGHT = 1000, PROJECTION_DEPTH = 215, ROAD_WIDTH = 2000, SPRITE_SIZES = 14, NEAREST = 60, FRAMES_PER_SECOND = 30, FRAME_MS = 33, SKY_WIDTH = 480, SKY_TURN = 2600;
    static final int CAR = 0, TRUCK = 3, PALM = 4, SIGN = 5, ROCK = 6, LAMP = 7, CRATE = 8;
    static final int[] WORLD_WIDTH = {1900, 1900, 1900, 2300, 3700, 2400, 2000, 1500, 900};
    boolean running = true;
    private final MIDlet app;
    private final Random random = new Random(20081);
    private final int[] bend = new int[SEGMENTS], height = new int[SEGMENTS], sideObject = new int[SEGMENTS], sideObjectX = new int[SEGMENTS];
    private final Image[] art = new Image[9];
    private final int[][] spriteX = new int[9][SPRITE_SIZES], spriteWidth = new int[9][SPRITE_SIZES], spriteHeight = new int[9][SPRITE_SIZES];
    private Image bike, sky, red, route, digits;
    private final int[] carZ = new int[12], carX = new int[12], carV = new int[12], carKind = new int[12];
    private final int[] boxZ = new int[5], boxX = new int[5];
    private final int[] roadX = new int[SEGMENTS_AHEAD + 1], roadY = new int[SEGMENTS_AHEAD + 1], roadHalfWidth = new int[SEGMENTS_AHEAD + 1], hiddenBelow = new int[SEGMENTS_AHEAD + 1];
    private int z, x, speed, lean, sway, touchTurn, time, score, best, crashFrames, parcelFrames, frame, gameOverFrames;
    private boolean isDemo = true, isOver;
    private int w, h;
    private Player tune;

    Road(MIDlet m) { super(false); app = m; setFullScreenMode(true); }

    private void load() throws Exception {
        String[] n = {"car0", "car1", "car2", "truck", "palm", "sign", "rock", "lamp", "crate"};
        DataInputStream in = new DataInputStream(getClass().getResourceAsStream("/sizes"));
        for (int i = 0; i < 9; i++) {
            art[i] = Image.createImage("/" + n[i] + ".png");
            for (int k = 0; k < SPRITE_SIZES; k++) { spriteX[i][k] = in.readUnsignedShort(); spriteWidth[i][k] = in.readUnsignedByte(); spriteHeight[i][k] = in.readUnsignedByte(); }
        }
        in.close();
        bike = Image.createImage("/bike.png"); sky = Image.createImage("/sky.png");
        red = Image.createImage("/red.png"); route = Image.createImage("/route.png"); digits = Image.createImage("/digits.png");
        for (int i = 0; i < SEGMENTS; i++) {
            double a = i * 2 * Math.PI / SEGMENTS;
            bend[i] = (int) (56 * Math.sin(a * 5) * Math.sin(a * 2 + 1) + 30 * Math.sin(a * 9));
            height[i] = (int) (1100 * Math.sin(a * 4) + 420 * Math.sin(a * 11 + 2));
            sideObject[i] = -1;
            int k = i % 16;
            if (Math.abs(bend[i]) > 44 && i % 5 == 0) { sideObject[i] = SIGN; sideObjectX[i] = bend[i] > 0 ? -1500 : 1500; }
            else if (k == 0) { sideObject[i] = LAMP; sideObjectX[i] = -1230; }
            else if (i % 3 == 1) { sideObject[i] = PALM; sideObjectX[i] = (random.nextInt(2) * 2 - 1) * (1500 + random.nextInt(1700)); }
            else if (i % 7 == 3) { sideObject[i] = ROCK; sideObjectX[i] = (random.nextInt(2) * 2 - 1) * (1350 + random.nextInt(1500)); }
        }
        try {
            RecordStore r = RecordStore.openRecordStore("best", true);
            if (r.getNumRecords() > 0) best = Integer.parseInt(new String(r.getRecord(1)));
            r.closeRecordStore();
        } catch (Exception e) { }
        try { tune = Manager.createPlayer(getClass().getResourceAsStream("/route.mid"), "audio/midi"); tune.setLoopCount(-1); tune.start(); } catch (Exception e) { }
    }

    private void startRide(boolean self) {
        isDemo = self; isOver = false; score = 0; time = 45 * FRAMES_PER_SECOND; speed = self ? 150 : 60; x = 0; crashFrames = 0; gameOverFrames = 0;
        for (int i = 0; i < carZ.length; i++) placeCar(i, (12 + i * 38) * SEGMENT_LENGTH);
        for (int i = 0; i < boxZ.length; i++) { boxZ[i] = wrapDistance(z + (24 + i * 34) * SEGMENT_LENGTH); boxX[i] = randomLane(); }
    }
    private int randomLane() { return (random.nextInt(3) - 1) * 620; }
    private void placeCar(int i, int ahead) { carZ[i] = wrapDistance(z + ahead); carX[i] = randomLane(); carKind[i] = random.nextInt(5) == 0 ? TRUCK : random.nextInt(3); carV[i] = 62 + random.nextInt(44); }
    private static int wrapDistance(int v) { int m = SEGMENTS * SEGMENT_LENGTH; v %= m; return v < 0 ? v + m : v; }

    public void run() {
        w = getWidth(); h = getHeight();
        try { load(); } catch (Exception e) { e.printStackTrace(); app.notifyDestroyed(); return; }
        startRide(true);
        long due = System.currentTimeMillis();
        while (running) {
            advance(); draw(getGraphics()); flushGraphics();
            due += FRAME_MS;
            long rest = due - System.currentTimeMillis();
            if (rest < -200) due = System.currentTimeMillis();
            try { Thread.sleep(rest > 1 ? rest : 1); } catch (InterruptedException e) { }
        }
    }

    protected void keyPressed(int code) {
        if (isDemo || isOver) { if (!isOver || gameOverFrames <= 0) startRide(false); return; }
    }
    protected void pointerPressed(int a, int b) { touchTurn = a < w / 3 ? -1 : a > w * 2 / 3 ? 1 : 0; keyPressed(0); }
    protected void pointerReleased(int a, int b) { touchTurn = 0; }

    private void advance() {
        frame++;
        int keys = getKeyStates(), go = touchTurn;
        if ((keys & LEFT_PRESSED) != 0) go = -1;
        if ((keys & RIGHT_PRESSED) != 0) go = 1;
        boolean brake = (keys & DOWN_PRESSED) != 0;
        int top = (keys & (UP_PRESSED | FIRE_PRESSED)) != 0 ? 250 : 215;
        if (isOver) { go = 0; top = 0; if (gameOverFrames > 0) gameOverFrames--; }
        if (isDemo) go = steerDemo();
        int here = z / SEGMENT_LENGTH;
        speed += speed < top ? 3 : -4;
        if (brake) speed -= 7;
        if (Math.abs(x) > 1080 && speed > 90) speed -= 9;
        if (speed < 0) speed = 0;
        z = wrapDistance(z + speed);
        lean += (go * 256 - lean) / 5;
        x += lean * speed / 1100 - bend[here] * speed / 900;
        if (x < -1500) x = -1500; if (x > 1500) x = 1500;
        sway = wrapSky(sway + bend[here] * speed);
        if (crashFrames > 0) crashFrames--;
        if (parcelFrames > 0) parcelFrames--;
        for (int i = 0; i < carZ.length; i++) {
            carZ[i] = wrapDistance(carZ[i] + carV[i]);
            int d = wrapDistance(carZ[i] - z);
            if (d > SEGMENTS * SEGMENT_LENGTH - 6 * SEGMENT_LENGTH) { placeCar(i, (SEGMENTS_AHEAD + random.nextInt(60)) * SEGMENT_LENGTH); continue; }
            if (d < 420 + speed && d > 200 && Math.abs(carX[i] - x) < (carKind[i] == TRUCK ? 480 : 400) && crashFrames == 0) { speed = 24; crashFrames = 40; if (!isDemo) time -= 60; }
        }
        for (int i = 0; i < boxZ.length; i++) {
            int d = wrapDistance(boxZ[i] - z);
            if (d < 420 + speed && Math.abs(boxX[i] - x) < 380) { parcelFrames = 24; score += 100; if (!isDemo) time += 75; boxZ[i] = wrapDistance(z + (SEGMENTS_AHEAD + 10 + random.nextInt(60)) * SEGMENT_LENGTH); boxX[i] = randomLane(); }
            else if (d > SEGMENTS * SEGMENT_LENGTH - 4 * SEGMENT_LENGTH) { boxZ[i] = wrapDistance(z + (SEGMENTS_AHEAD + 10 + random.nextInt(60)) * SEGMENT_LENGTH); boxX[i] = randomLane(); }
        }
        if (!isDemo && !isOver) {
            score += speed / 60;
            if (--time <= 0) { isOver = true; gameOverFrames = 45; if (score > best) { best = score; saveBest(); } }
        }
        if (isOver && gameOverFrames <= 0 && frame % 400 == 0) startRide(true);
    }
    private int steerDemo() {
        int want = x, near = 40 * SEGMENT_LENGTH;
        for (int i = 0; i < boxZ.length; i++) { int d = wrapDistance(boxZ[i] - z); if (d < near) { near = d; want = boxX[i]; } }
        for (int i = 0; i < carZ.length; i++) {
            int d = wrapDistance(carZ[i] - z);
            if (d < 17 * SEGMENT_LENGTH && Math.abs(carX[i] - want) < 560) want = carX[i] > 0 ? carX[i] - 760 : carX[i] + 760;
        }
        int off = want - x + bend[z / SEGMENT_LENGTH] * 7;
        return off > 90 ? 1 : off < -90 ? -1 : 0;
    }
    private int wrapSky(int v) { int m = SKY_WIDTH * SKY_TURN; v %= m; return v < 0 ? v + m : v; }
    private void saveBest() {
        try {
            RecordStore r = RecordStore.openRecordStore("best", true); byte[] b = String.valueOf(best).getBytes();
            if (r.getNumRecords() > 0) r.setRecord(1, b, 0, b.length); else r.addRecord(b, 0, b.length);
            r.closeRecordStore();
        } catch (Exception e) { }
    }

    private void draw(Graphics g) {
        int here = z / SEGMENT_LENGTH, part = z % SEGMENT_LENGTH, level = height[here] + (height[(here + 1) % SEGMENTS] - height[here]) * part / SEGMENT_LENGTH + CAMERA_HEIGHT;
        int horizon = h * 44 / 100, half = w / 2, slope = (height[(here + 12) % SEGMENTS] - height[here]) / 80;
        int s = sway / SKY_TURN, top = horizon - 146 + slope;
        g.setColor(0x2c1a4a); g.fillRect(0, 0, w, h);
        for (int a = -s; a < w; a += SKY_WIDTH) g.drawImage(sky, a, top, Graphics.TOP | Graphics.LEFT);
        g.setColor(0xc86a4c); g.fillRect(0, top + 150, w, h);
        int cx = -(bend[here] * part / SEGMENT_LENGTH), off = 0, floor = h;
        for (int i = 0; i <= SEGMENTS_AHEAD; i++) {
            int k = (here + i) % SEGMENTS, dz = i * SEGMENT_LENGTH - part; if (dz < NEAREST) dz = NEAREST;
            int scale = PROJECTION_DEPTH * 1024 / dz;
            roadX[i] = half + ((off / 13 - x) * scale >> 10); roadY[i] = horizon + ((level - height[k]) * scale >> 10); roadHalfWidth[i] = ROAD_WIDTH / 2 * scale >> 10;
            off += cx; cx += bend[k];
            hiddenBelow[i] = floor; if (roadY[i] < floor) floor = roadY[i];
        }
        floor = h;
        for (int i = 1; i <= SEGMENTS_AHEAD; i++) {
            if (roadY[i] >= floor) continue;
            boolean light = ((here + i) / 3 & 1) == 0; int fog = i * 5 / SEGMENTS_AHEAD;
            int sand = mix(light ? 0xd98a5a : 0xcc7a50, fog), kerb = light ? 0xe8283a : mix(0xfff0e4, fog), tar = mix(light ? 0x4c4458 : 0x463e52, fog);
            int y0 = roadY[i - 1], y1 = roadY[i], from = Math.min(y0, floor) - 1;
            for (int y = from; y >= y1; y--) {
                int t = y0 == y1 ? 0 : (y0 - y) * 256 / (y0 - y1), mx = roadX[i - 1] + ((roadX[i] - roadX[i - 1]) * t >> 8), mw = roadHalfWidth[i - 1] + ((roadHalfWidth[i] - roadHalfWidth[i - 1]) * t >> 8), e = mw / 11 + 1, m = mw / 44;
                g.setColor(sand); g.drawLine(0, y, w, y);
                g.setColor(kerb); g.drawLine(mx - mw - e, y, mx + mw + e, y);
                g.setColor(tar); g.drawLine(mx - mw, y, mx + mw, y);
                if (light && mw > 14) { g.setColor(mix(0xffe6cc, fog)); int q = mw * 31 / 100; g.drawLine(mx - q - m, y, mx - q + m, y); g.drawLine(mx + q - m, y, mx + q + m, y); }
            }
            floor = y1;
        }
        for (int i = SEGMENTS_AHEAD - 1; i > 1; i--) {
            int k = (here + i) % SEGMENTS;
            if (sideObject[k] >= 0) drawThing(g, sideObject[k], i, 0, sideObjectX[k]);
            for (int c = 0; c < boxZ.length; c++) if (boxZ[c] / SEGMENT_LENGTH == k) drawThing(g, CRATE, i, boxZ[c] % SEGMENT_LENGTH, boxX[c]);
            for (int c = 0; c < carZ.length; c++) if (carZ[c] / SEGMENT_LENGTH == k) drawThing(g, carKind[c], i, carZ[c] % SEGMENT_LENGTH, carX[c]);
        }
        int pose = 2 + (lean > 170 ? 2 : lean > 60 ? 1 : lean < -170 ? -2 : lean < -60 ? -1 : 0), by = h - 104 + (speed > 40 ? frame / 2 & 1 : 0) + (crashFrames > 24 ? -((crashFrames - 24) * (40 - crashFrames)) / 5 : 0);
        g.setColor(0x2e2638); g.fillArc(half - 26, h - 30, 52, 12, 0, 360);
        if (crashFrames == 0 || (crashFrames & 2) == 0) g.drawRegion(bike, pose * 60, 0, 60, 84, 0, half - 30, by, Graphics.TOP | Graphics.LEFT);
        drawScores(g);
    }
    private static int mix(int c, int fog) {
        int r = c >> 16, a = c >> 8 & 255, b = c & 255; fog *= 26;
        return r + ((226 - r) * fog >> 8) << 16 | a + ((116 - a) * fog >> 8) << 8 | b + ((104 - b) * fog >> 8);
    }
    private void drawThing(Graphics g, int kind, int i, int part, int at) {
        int t = part * 256 / SEGMENT_LENGTH, mx = roadX[i] + ((roadX[i + 1] - roadX[i]) * t >> 8), my = roadY[i] + ((roadY[i + 1] - roadY[i]) * t >> 8), mw = roadHalfWidth[i] + ((roadHalfWidth[i + 1] - roadHalfWidth[i]) * t >> 8);
        int want = WORLD_WIDTH[kind] * mw / ROAD_WIDTH, k = 0;
        while (k < SPRITE_SIZES - 1 && spriteWidth[kind][k] > want) k++;
        if (k > 0 && want - spriteWidth[kind][k] > spriteWidth[kind][k - 1] - want) k--;
        int ww = spriteWidth[kind][k], hh = spriteHeight[kind][k], y = my - hh, show = Math.min(hh, hiddenBelow[i] - y);
        int l = mx + at * mw / 1000 - ww / 2;
        if (kind == CRATE) y -= (frame / 3 & 3) == 3 ? 1 : frame / 3 & 3;
        if (show <= 0 || l > w || l + ww < 0) return;
        g.drawRegion(art[kind], spriteX[kind][k], 0, ww, show, 0, l, y, Graphics.TOP | Graphics.LEFT);
    }
    private void drawNumber(Graphics g, int n, int right, int y, int least) {
        int dw = digits.getWidth() / 10;
        for (int i = 0; i < least || n > 0; i++, n /= 10) { right -= dw; g.drawRegion(digits, n % 10 * dw, 0, dw, digits.getHeight(), 0, right, y, Graphics.TOP | Graphics.LEFT); }
    }
    private void drawScores(Graphics g) {
        g.setFont(Font.getFont(Font.FACE_SYSTEM, Font.STYLE_BOLD, Font.SIZE_SMALL));
        if (isDemo || isOver) {
            int y = h / 9;
            if (isOver) { drawOutlinedText(g, "TIME IS UP", y - 12); }
            g.drawImage(red, w / 2, y, Graphics.TOP | Graphics.HCENTER); g.drawImage(route, w / 2, y + red.getHeight() - 7, Graphics.TOP | Graphics.HCENTER);
            if (isOver) { drawNumber(g, score, w / 2 + 34, y + 96, 5); }
            if (frame / 14 % 3 != 0) drawOutlinedText(g, isOver ? "Press a key to ride again" : "Press a key to ride", h - 14 - g.getFont().getHeight());
            return;
        }
        drawNumber(g, score, w - 5, 5, 5); drawNumber(g, (time + FRAMES_PER_SECOND - 1) / FRAMES_PER_SECOND, 44, 5, 2);
        g.setColor(time < 300 && frame / 5 % 2 == 0 ? 0xffffff : 0xe8283a); g.fillRect(6, 26, Math.min(w - 12, time * (w - 12) / 1800), 3);
        if (parcelFrames > 0) drawOutlinedText(g, "Parcel! +2.5 s", 40 + parcelFrames / 3);
    }
    private void drawOutlinedText(Graphics g, String s, int y) {
        g.setColor(0x3a0a24);
        for (int i = 0; i < 9; i++) if (i != 4) g.drawString(s, w / 2 + i % 3 - 1, y + i / 3 - 1, Graphics.TOP | Graphics.HCENTER);
        g.setColor(0xffffff); g.drawString(s, w / 2, y, Graphics.TOP | Graphics.HCENTER);
    }
}
