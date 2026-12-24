import javax.microedition.lcdui.*;
import javax.microedition.midlet.*;

/**
 * For measuring from outside how long a key takes to change the picture, and how evenly pictures
 * come: the upper half turns from dark to bright and back at every key press, and in the lower
 * half a bar moves on by itself, thirty times a second the way games time themselves.
 */
public class Reply extends MIDlet implements Runnable {
    Face face;
    boolean open;

    final class Face extends Canvas {
        volatile boolean lit;
        int at;
        Face() { setFullScreenMode(true); }
        public void paint(Graphics g) {
            int w = getWidth(), h = getHeight();
            g.setColor(lit ? 0xFFFFFF : 0x202020);
            g.fillRect(0, 0, w, h / 2);
            g.setColor(0x203060);
            g.fillRect(0, h / 2, w, h - h / 2);
            // Many colours, so that a picture can be told from an empty screen.
            for (int i = 0; i < 24; i++) { g.setColor(i * 0x0A0510 + 0x100000); g.fillRect(i * w / 24, h - 12, w / 24 + 1, 12); }
            g.setColor(0xF0C020);
            g.fillRect(at * 8 % w, h / 2 + 20, 24, h / 4);
        }
        public void keyPressed(int k) { lit = !lit; repaint(); }
    }

    public void startApp() {
        if (open) return;
        open = true;
        face = new Face();
        Display.getDisplay(this).setCurrent(face);
        new Thread(this).start();
    }
    public void run() {
        long next = System.currentTimeMillis();
        while (open) {
            face.at++;
            face.repaint();
            face.serviceRepaints();
            next += 33;
            long left = next - System.currentTimeMillis();
            if (left > 0) try { Thread.sleep(left); } catch (InterruptedException e) { return; }
        }
    }
    public void pauseApp() { }
    public void destroyApp(boolean b) { open = false; }
}
