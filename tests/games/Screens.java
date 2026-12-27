import java.util.Date;
import javax.microedition.lcdui.*;
import javax.microedition.midlet.MIDlet;

/** One of each of the phone's own screens, for tests/emulator/phone-screens.ts. Says what it is told. */
public class Screens extends MIDlet implements CommandListener, ItemStateListener, ItemCommandListener {
    Command save = new Command("Save", Command.OK, 1), help = new Command("Help", Command.HELP, 2), back = new Command("Back", Command.BACK, 1);
    Command buy = new Command("Buy", Command.ITEM, 1), gift = new Command("Gift", Command.ITEM, 2);
    List list;
    Form form;
    TextBox box;
    TextField name, number, secret;
    ChoiceGroup level, extras, zone;
    Gauge volume, busy;
    DateField date;
    StringItem coins;
    Canvas canvas;

    void show(Displayable d) { Display.getDisplay(this).setCurrent(d); }
    static void say(String s) { System.out.println(s); }
    Image dot(int color) {
        Image im = Image.createImage(16, 16);
        Graphics g = im.getGraphics();
        g.setColor(color);
        g.fillRect(0, 0, 16, 16);
        g.setColor(0xFFFFFF);
        g.fillRect(4, 4, 8, 8);
        return im;
    }
    public void startApp() {
        if (list != null) return;
        list = new List("Main \"menu\"", List.IMPLICIT);
        String[] rows = { "New game", "High score", "Long alert", "Letter", "Canvas", "Loading", "Row 7", "Row 8", "Row 9", "Row 10", "Row 11", "Row 12", "Row 13", "Last row" };
        for (int i = 0; i < rows.length; i++) list.append(rows[i], i < 3 ? dot(0x8040 * (i + 1)) : null);
        list.addCommand(back);
        list.setCommandListener(this);

        form = new Form("High score");
        form.append(new StringItem("Well done", "You reached 12,450 points. Enter your name for the table."));
        form.append(name = new TextField("Name", "", 12, TextField.ANY));
        form.append(number = new TextField("Age", "", 3, TextField.NUMERIC));
        form.append(secret = new TextField("PIN", "", 8, TextField.ANY | TextField.PASSWORD));
        form.append(level = new ChoiceGroup("Difficulty", Choice.EXCLUSIVE, new String[] { "Easy", "Normal", "Hard" }, null));
        form.append(extras = new ChoiceGroup("Extras", Choice.MULTIPLE, new String[] { "Music", "Vibration" }, null));
        form.append(zone = new ChoiceGroup("Region", Choice.POPUP, new String[] { "Europe", "Asia", "Africa" }, null));
        form.append(volume = new Gauge("Volume", true, 10, 6));
        form.append(date = new DateField("Birthday", DateField.DATE));
        form.append(new ImageItem("Prize", dot(0xC45E57), ImageItem.LAYOUT_CENTER, null));
        coins = new StringItem("Shop", "100 coins");
        coins.addCommand(buy);
        coins.addCommand(gift);
        coins.setItemCommandListener(this);
        form.append(coins);
        form.addCommand(save);
        form.addCommand(help);
        form.addCommand(back);
        form.setCommandListener(this);
        form.setItemStateListener(this);

        box = new TextBox("Letter", "", 400, TextField.ANY);
        box.addCommand(save);
        box.addCommand(back);
        box.setCommandListener(this);

        canvas = new Canvas() {
            public void paint(Graphics g) {
                g.setColor(0x203040);
                g.fillRect(0, 0, getWidth(), getHeight());
            }
            public void keyPressed(int k) { say("key " + k); }
        };
        canvas.addCommand(save);
        canvas.addCommand(help);
        canvas.addCommand(back);
        canvas.setCommandListener(this);
        show(list);
    }
    public void pauseApp() { }
    public void destroyApp(boolean b) { }

    public void commandAction(Command c, Displayable d) {
        say("command " + c.getLabel() + " on " + d.getTitle());
        if (d == list && c.getLabel().equals("Select")) {
            int i = list.getSelectedIndex();
            say("row " + i);
            if (i == 1) show(form);
            if (i == 2) {
                StringBuffer b = new StringBuffer();
                for (int k = 1; k <= 40; k++) b.append("Rule " + k + ": play fair. ");
                Alert a = new Alert("Rules", b.toString(), null, null);
                a.setTimeout(Alert.FOREVER);
                show(a);
            }
            if (i == 3) show(box);
            if (i == 4) show(canvas);
            if (i == 5) {
                Alert a = new Alert("Loading", "Getting the next level", dot(0x3060C0), null);
                a.setIndicator(new Gauge(null, false, 10, 4));
                a.setTimeout(Alert.FOREVER);
                show(a);
            }
        } else if (c == back) show(list);
        else if (c == save && d == form) say("saved " + name.getString() + "/" + number.getString() + "/" + secret.getString() + "/" + level.getSelectedIndex() + "/" + extras.isSelected(0) + extras.isSelected(1) + "/" + zone.getSelectedIndex() + "/" + volume.getValue() + "/" + (date.getDate() == null ? "-" : "" + date.getDate().getTime()));
        else if (c == save && d == box) say("wrote " + box.getString().replace('\n', '|'));
    }
    public void commandAction(Command c, Item i) { say("item " + c.getLabel() + " on " + i.getLabel()); }
    public void itemStateChanged(Item i) { say("changed " + i.getLabel()); }
}
