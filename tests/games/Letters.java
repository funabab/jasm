import javax.microedition.lcdui.*;
import javax.microedition.midlet.MIDlet;

public class Letters extends MIDlet implements Runnable {
    static final int MENU = 0, LETTER_FIRST = 1, DIGIT_FIRST = 2, KEY_CLEAR = -8, NEXT_LETTER_WITHIN_MS = 900;
    static final String[] LETTERS_FIRST = { " 0", ".1", "ABC2", "DEF3", "GHI4", "JKL5", "MNO6", "PQRS7", "TUV8", "WXYZ9" };
    static final String[] DIGITS_FIRST = { "0 ", "1.", "2abc", "3def", "4ghi", "5jkl", "6mno", "7pqrs", "8tuv", "9wxyz" };
    int entry = MENU, lastDigit = -1, letterTurn, frame;
    long lastPress;
    StringBuffer name = new StringBuffer();
    boolean running;

    class Screen extends Canvas {
        Screen() { setFullScreenMode(true); }
        public void keyPressed(int key) { pressed(key); }
        public void paint(Graphics g) {
            g.setColor(entry == MENU ? 0x203040 : 0x402030);
            g.fillRect(0, 0, getWidth(), getHeight());
            g.setColor(0xFFFFFF);
            g.drawString(entry == MENU ? "1 or 2 for a name" : "Your name", getWidth() / 2, 40, Graphics.TOP | Graphics.HCENTER);
            if (entry != MENU) g.drawString(name.toString(), getWidth() / 2, 120, Graphics.TOP | Graphics.HCENTER);
            paintMovingSquare(g);
        }
        void paintMovingSquare(Graphics g) { g.fillRect(frame * 5 % getWidth(), getHeight() - 20, 10, 10); }
    }
    Screen screen;

    synchronized void pressed(int key) {
        if (entry == MENU) {
            if (key == Canvas.KEY_NUM1 || key == Canvas.KEY_NUM2) { entry = key == Canvas.KEY_NUM1 ? LETTER_FIRST : DIGIT_FIRST; name.setLength(0); lastDigit = -1; }
            return;
        }
        if (key >= Canvas.KEY_NUM0 && key <= Canvas.KEY_NUM9) {
            int digit = key - Canvas.KEY_NUM0;
            String s = (entry == LETTER_FIRST ? LETTERS_FIRST : DIGITS_FIRST)[digit];
            long now = System.currentTimeMillis();
            if (digit == lastDigit && now - lastPress < NEXT_LETTER_WITHIN_MS) { letterTurn = (letterTurn + 1) % s.length(); name.setCharAt(name.length() - 1, s.charAt(letterTurn)); }
            else if (name.length() < 8) { letterTurn = 0; lastDigit = digit; name.append(s.charAt(0)); }
            lastPress = now;
        } else if (key == (entry == LETTER_FIRST ? Canvas.KEY_POUND : KEY_CLEAR)) {
            if (name.length() > 0) name.setLength(name.length() - 1);
            lastDigit = -1;
        } else if (screen.getGameAction(key) == Canvas.FIRE) { System.out.println("done " + name); entry = MENU; return; }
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
