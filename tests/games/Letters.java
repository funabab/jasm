import javax.microedition.lcdui.*;
import javax.microedition.midlet.MIDlet;

/**
 * A game that has letters on its number keys and draws them itself, for tests/emulator/text-entry.ts and
 * tests/browser/run.ts. Key 1 in the menu asks for a name the common way: large letters, # takes one away.
 * Key 2 does it as others do: the digit comes first, then small letters, and the clear key takes one
 * away. Fire is the end of the name. Says each name on its way.
 */
public class Letters extends MIDlet implements Runnable {
    static final String[] LARGE = { " 0", ".1", "ABC2", "DEF3", "GHI4", "JKL5", "MNO6", "PQRS7", "TUV8", "WXYZ9" };
    static final String[] SMALL = { "0 ", "1.", "2abc", "3def", "4ghi", "5jkl", "6mno", "7pqrs", "8tuv", "9wxyz" };
    /** 0 is the menu, 1 and 2 are the two ways. */
    int way, last = -1, turn, frame;
    long since;
    StringBuffer name = new StringBuffer();
    boolean running;

    class Screen extends Canvas {
        Screen() { setFullScreenMode(true); }
        public void keyPressed(int key) { pressed(key); }
        public void paint(Graphics g) {
            g.setColor(way == 0 ? 0x203040 : 0x402030);
            g.fillRect(0, 0, getWidth(), getHeight());
            g.setColor(0xFFFFFF);
            g.drawString(way == 0 ? "1 or 2 for a name" : "Your name", getWidth() / 2, 40, Graphics.TOP | Graphics.HCENTER);
            if (way != 0) g.drawString(name.toString(), getWidth() / 2, 120, Graphics.TOP | Graphics.HCENTER);
            // Something moves all the time, as in most games.
            g.fillRect(frame * 5 % getWidth(), getHeight() - 20, 10, 10);
        }
    }
    Screen screen;

    synchronized void pressed(int key) {
        if (way == 0) {
            if (key == Canvas.KEY_NUM1 || key == Canvas.KEY_NUM2) { way = key - Canvas.KEY_NUM0; name.setLength(0); last = -1; }
            return;
        }
        if (key >= Canvas.KEY_NUM0 && key <= Canvas.KEY_NUM9) {
            int k = key - Canvas.KEY_NUM0;
            String s = (way == 1 ? LARGE : SMALL)[k];
            long now = System.currentTimeMillis();
            if (k == last && now - since < 900) { turn = (turn + 1) % s.length(); name.setCharAt(name.length() - 1, s.charAt(turn)); }
            else if (name.length() < 8) { turn = 0; last = k; name.append(s.charAt(0)); }
            since = now;
        } else if (key == (way == 1 ? Canvas.KEY_POUND : -8)) {
            if (name.length() > 0) name.setLength(name.length() - 1);
            last = -1;
        } else if (screen.getGameAction(key) == Canvas.FIRE) { System.out.println("done " + name); way = 0; return; }
        System.out.println("name " + name);
    }
    public void run() {
        while (running) {
            frame++;
            screen.repaint();
            screen.serviceRepaints();
            try { Thread.sleep(80); } catch (InterruptedException e) { }
        }
    }
    public void startApp() {
        if (screen == null) screen = new Screen();
        Display.getDisplay(this).setCurrent(screen);
        if (!running) { running = true; new Thread(this).start(); }
    }
    public void pauseApp() { }
    public void destroyApp(boolean always) { running = false; }
}
