import javax.microedition.lcdui.*;
import javax.microedition.midlet.*;

public class Reply extends MIDlet implements Runnable {
    static final int MANY_COLOURS = 24, FRAME_MS = 33;
    Face face;
    boolean isRunning;

    final class Face extends Canvas {
        volatile boolean isBright;
        int frame;
        Face() { setFullScreenMode(true); }
        public void paint(Graphics g) {
            int w = getWidth(), h = getHeight();
            g.setColor(isBright ? 0xFFFFFF : 0x202020);
            g.fillRect(0, 0, w, h / 2);
            g.setColor(0x203060);
            g.fillRect(0, h / 2, w, h - h / 2);
            for (int i = 0; i < MANY_COLOURS; i++) { g.setColor(i * 0x0A0510 + 0x100000); g.fillRect(i * w / MANY_COLOURS, h - 12, w / MANY_COLOURS + 1, 12); }
            g.setColor(0xF0C020);
            g.fillRect(frame * 8 % w, h / 2 + 20, 24, h / 4);
        }
        public void keyPressed(int k) { isBright = !isBright; repaint(); }
    }

    public void startApp() {
        if (isRunning) return;
        isRunning = true;
        face = new Face();
        Display.getDisplay(this).setCurrent(face);
        new Thread(this).start();
    }
    public void run() {
        long next = System.currentTimeMillis();
        while (isRunning) {
            face.frame++;
            face.repaint();
            face.serviceRepaints();
            next += FRAME_MS;
            long left = next - System.currentTimeMillis();
            if (left > 0) try { Thread.sleep(left); } catch (InterruptedException e) { return; }
        }
    }
    public void pauseApp() { }
    public void destroyApp(boolean b) { isRunning = false; }
}
