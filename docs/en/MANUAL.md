# Nomos Map manual

[README](../../README.md) · [Environment variables](ENVIRONMENT.md) · [Development](DEVELOPMENT.md) · [Deployment (Turkish)](../YAYIN.md)

## Starting it

**Easiest way:** double-click the **Nomos Map** icon on the desktop (or `Zorby Map Başlat.bat` in the project folder).
On macOS double-click `Zorby Map Başlat.command`; on Linux type `sh "Zorby Map Başlat.sh"` in a terminal opened in the
folder. All three run the same launcher (`tools/baslat.mjs`). A black window opens (a Terminal window on macOS and
Linux), the site opens in your browser by itself, and the window shows an `https://....trycloudflare.com`
address anyone can use (it is also copied to the clipboard). Send that address to the delegates.

- The site runs while the window is open; closing the window shuts the site down.
- The internet address changes on every start. Committees, maps and passwords stay the same.
- If the site is already running, a second copy does not start; the running one is shown.
- When the internet address opens, the window also shows a **setup key** (created on first start and kept in
  `kurulum-anahtari.txt` in the data folder). Creating a committee on your own computer does not change; the key is asked
  only when someone creates a committee or imports a project file from another device. Do not give it to delegates.
  Without an internet address there is no setup key: if the site opened only on this computer and Wi-Fi, anyone on
  the same Wi-Fi can create a committee without a key.
- On first start the required packages install themselves. Node.js 22.15 or later must be installed (the current LTS is
  fine). The launcher checks the Node version before starting the server; if Node is missing or too old it says how to
  install it and offers winget on Windows or Homebrew on macOS when available. On Linux it does not install anything
  itself and prints the nodejs.org address. The tests (`npm test`) need this version too.
- If `node_modules` is missing, half copied or left over from an older version, the launcher reinstalls the packages
  with `npm ci` (needs internet). All current packages are plain JavaScript, so a `node_modules` folder coming from
  another operating system works too. `--dry-run` (e.g. `node tools/baslat.mjs --dry-run`) prints what it would do
  without installing anything or starting a server.

**To start it by hand:**

```bash
npm install
```

```bash
npm start
```

The server prints `http://localhost:3000` for your own computer and a local network address such as
`http://192.168.x.x:3000` for delegates on the same Wi-Fi.

## Demo session

With the server running:

```bash
node tools/seed_demo.mjs http://localhost:3000
```

This sets up a sample Lebanon crisis: Crisis Staff, two cabinet groups, four delegate/observer sign-ins, parties and
items that are visible to different parties. It prints the join code; usernames and test passwords are at the top of
`tools/seed_demo.mjs`. Do not use these passwords in a real committee.

The script only writes to a server that has no committees yet. If you really want to add the demo to a server that
already has committees, add `--zorla` at the end.

## Sharing package

```bash
npm run paketle
```

Builds `paket/zorby-map-<version>-<date>.zip` for sending the app to someone else. The map data (`public/data`) is
included; your committees (`data/`), raw data (`raw/`), `node_modules` and `.git` are not.
No Claude or other tool is needed, and no extra program besides Node.js. The recipient extracts the zip into a folder
and uses the launcher for their system: `Zorby Map Başlat.bat` on Windows, `Zorby Map Başlat.command` on macOS
(double-click), `sh "Zorby Map Başlat.sh"` on Linux. The packages are installed on first launch. In the zip
`.command` and `.sh` are stored with the executable bit. If the zip arrived through an app such as WhatsApp or Mail,
macOS quarantines the unsigned launcher and a double-click says it "is damaged and can't be opened" (a browser download
says it "cannot be verified"); the file is not broken. Then type `sh` and a space in Terminal and drag `Zorby Map Başlat.command` into the window. When the launcher
sees the quarantine it asks whether to remove the mark from its own folder only; the steps are in `BENİ OKU.txt` inside the package.

The zip is optional: sending the folder as it is (USB stick, cloud folder) works too. If `node_modules` is missing,
incomplete or left over from another version, the launcher reinstalls it. The same folder or the same zip is used on a
home computer and on a server; for the server, see the `docs/YAYIN.md` link above.

## Using it

1. **Set up the committee.** On the start screen, "Create a new session": committee name, your name, your username and
   password. An 8-character join code appears (committees created before 22 November 2026 keep their 6-character code,
   which still works). The code and address are always available later under **Invite** in the top bar.
2. **Add the parties.** In the **Parties** tab of the left panel, press "Add party" and type its name; its color, the
   delegates' username and password, and its army are prepared together. Enter adds it and moves on to the next one, an
   empty Enter finishes; at the end the sign-in cards appear in one window (only that browser tab knows the passwords, so
   copy or print the cards then). For a party that takes no part in war, such as the press or an observer, turn off "Has an
   army"; for a power played by the Crisis Staff, turn off "Delegates can sign in". Username, password, role, cabinet,
   permission and legend are under "Advanced". All of a party's delegates sign in with the same username and, by default,
   can only view.
   No color is asked: it is given by itself, and whoever wants another tone opens the folded "Advanced: color" row in the
   window. Each party is a card: pressing it opens its sign-ins, relations, "Place unit" and "View as". To change the
   color, press the plate or open the folded "Advanced: color" row in the details; the army, the sign-in and the icons of
   that color are repainted in one step, and Ctrl+Z undoes all of them together. A second sign-in for a party (Intelligence, Defence) is added with "Add sign-in". "Place unit" puts an icon in
   the party's color that only that party sees.
   For many parties, "Bulk add parties" in the ⋯ menu adds one name per line, or lines of
   `username:password:Display name:cabinet`, with a preview; the table has no color column and each line gets its own
   tone. You can put parties into cabinets (groups) such as "Cabinet A" or "NATO Members"; a cabinet's badge color is
   given by itself too (change it in the folded "Advanced: color" row of the cabinet card).
   When a sign-in, a party or a cabinet is deleted, the window names the country that will be left without a player; afterwards "Open the
   country" in the notice lets you pick its new party. A new sign-in with the same name is not linked to the country by itself.
   Older committees open as they are: sign-ins and armies stay on separate cards, "Match" is suggested at the top of the
   tab, and nothing changes unless you confirm.
   Wrong password, username or code attempts are not counted and lock no one out. The server checks passwords in turn
   and shares the turns fairly, first between networks and then between the addresses and accounts inside each network.
   A network is one IPv4 address or one IPv6 /48 block: the thousands of addresses in the IPv6 block given to a home, a
   school or a hosting account count as one network. So heavy guessing from another network delays your sign-in by a few
   seconds: 1-5 seconds were measured for a flood from one machine with 6,000 connections at once, 9 seconds with 10,000
   connections. The delay grows as the guesser opens more connections or while the server's machine is busy with other
   work; meanwhile every response of the server slows down, not only sign-in. Such a flood is handled at the tunnel or
   network layer, not in the code. Even when guessing comes from many networks at once and the queue fills up, the
   server drops the excess from the network that is guessing the most; your sign-in is not refused and gets a place in
   the queue, but its wait grows linearly with the number of guessing networks. The number of connections in the flood
   matters too: below 5,000 connections the server checks 85-110 passwords per second, and a thousand separate networks
   with 3,000 connections took 9-13 seconds. Connections beyond 5,000 get an answer and come straight back, so the rate
   drops to about 12 per second. From one machine with 6,000 connections, about 2.5 seconds were measured with 25
   networks, about 8.5 seconds with 100 networks and 20-22 seconds with 256 networks; with a thousand networks the
   sign-in may not return while the flood lasts. When the flood stops, the queue drains at 85-110 per second: if the
   guesser closes its connections, sign-in completes within 1-2 seconds; if it keeps them open, within 9-14 seconds
   with a thousand networks. While heavy guessing comes
   from the same network (the same school internet), sign-ins from that network may get "The server is very busy right
   now" or be delayed: the server cannot tell requests from one address apart. Sign-in works again as soon as the
   guessing stops; there is no waiting period. Heavy guessing shows up in the server console as information-only lines
   (50 wrong attempts on one account, 200 on one committee or 1,000 wrong attempts or busy responses on the whole server
   within 10 minutes).
3. **Prepare the map.** A committee starts empty. On the first opening the map frames the countries and units you can see; once you have moved it, your last view is remembered. In the **Map** tab, use the "Layer" button to create your layers (if you place
   something while there is no layer, the first layer is created for you). The tools are on the floating bar above the map:
   Select, Marker, Area, Line, Front arrow, Range, Text, Measure and the **Borders** menu.
4. **Countries and borders.** Click a country to change its name, color and description. The fastest way to move a border
   is **Transfer territory**: select the country that gives up land, roughly draw around the area to move, and choose which
   country, or a new one, receives it. Only the selected country's land inside the drawing changes hands; if the drawing
   spills into neighbouring countries or the sea, they are left untouched. "Edit border" opens only the vertices in the visible part of the map, so it stays smooth even for
   large countries like Russia. "Split", "Merge", "Transfer provinces" and "Set up a new country" are in the same menu. Country changes are first visible only to the
   Crisis Staff; "Publish to everyone" in the right panel opens them. The box "Join the country statuses too" in the merge
   window is on by default: population, GDP, treasury, debt, foreign trade and monthly income and expenses are converted
   and added up, debt items and facilities go to the remaining country, and rates stay those of the remaining country. If
   an ongoing event touches only one of the two countries, the total still holds: the event keeps its share until it ends,
   then it is gone. If the merge is waiting to be published, the country statuses are joined when it is published.
5. **Who can see it?** Every new item takes the visibility of the layer it is added to: if the layer is public, the item
   starts public too. Click an item and change it with **Who can see this?** in the right panel (Same as layer, Everyone,
   Crisis Staff only, Selected parties). In the left panel you can drag items onto another layer to move them; a moved item
   takes its new layer's visibility. "Who can see it?" in a layer's ⋯ menu opens or closes a whole layer at once.
   **Order within a layer.** In the Map panel a layer's items start in the order they were added; the Crisis Staff can
   change that order. Drag a row onto another row of the same layer: a thin line appears above or below that row,
   depending on whether the pointer is in its upper or lower half, and the item lands there when you drop it. Several rows
   picked with Ctrl move together and keep their order among themselves. Dropping on the rows of another layer moves the
   item to that layer at that spot; dropping on the layer header or on the empty part of its block moves it to the end of
   the layer. A long list scrolls by itself when you drag near its edge. You can also do it without dragging: the row's
   ⋯ button, right-click or a long
   press on touch screens opens "Move up", "Move down", "Move to top" and "Move to bottom"; on a focused row **Alt+↑** and
   **Alt+↓** move it one step. Ordering is off while the search box has text and in a locked layer (the menu says why).
   Each reorder is a single step that **Ctrl+Z** undoes. The order only changes the list in the panel: which item is drawn
   on top of which on the map stays the same. Delegates see the items they can see in the same order; they cannot reorder.
   The ⋮⋮ grip on the left of a row shows that it can be dragged; on phones and tablets drag the row by its grip (the rest
   of the row scrolls the list), and a short tap on the grip opens the row's menu. Country and province rows tied to a
   layer stay at the top of the layer in name order and cannot be reordered; they can be dragged to another layer.
   **Order of the layers.** A new layer goes to the bottom of the list. Grab a layer by its header (or by the ⋮⋮ grip on
   the left of the header) and drag it up or down: a thin line between two layers shows where it will land, and the
   layer's name follows the pointer. Over the rows of an open, long layer the dragged layer goes above it when the
   pointer is in its upper half and below it in its lower half; if that line is off screen, a "↑ Above: ..." or "↓
   Below: ..." marker appears at the edge of the panel. A long list scrolls by itself near its edge; **Esc** cancels. On
   phones and tablets drag the grip, or tap it to open the layer's menu. The layer's ⋯ menu has "Move up", "Move down",
   "Move to top" and "Move to bottom". Click the layer's header (or a button in it), then **Alt+↑** and **Alt+↓** move
   the layer one step and the panel keeps it in view. Each move is a single step that **Ctrl+Z** undoes. The layer order
   also affects the map: where areas, circles, lines and arrows overlap, the one from the layer higher in the list is
   drawn on top.
   Markers and unit symbols are not affected by the layer order. (In Google My Maps the layer order does not change the
   drawing; here it does.) Delegates see the layers in the Crisis Staff's order and cannot reorder them.
6. **See through a party's eyes.** **View as** in the top bar shows the map exactly as the chosen party (a delegate or an
   observer) sees it. The map is read-only in this mode, and the left panel keeps only the two tabs that party would have:
   Map and Updates. The Parties, War and History tabs come back when you leave the mode.
7. **Delegates join.** On the start screen, "Join a session": code, username, password. Changes appear on everyone's screen
   at once. To let a delegate move an item, use "Can edit this item" under the item's "More settings". Delegates allowed to
   add items can place their own notes on the map; only they and the Crisis Staff see these. Delegates are never asked
   for a color or a party: the icons, areas, lines and arrows they place take their own party's color. In the "Who am I"
   window of the account menu, the "Items your party added" row counts what every delegate using the same sign-in added.
   A committee holds at most 20,000 items, and points and text have a ceiling too. Delegates stop at 90% of these
   ceilings (18,000 items) and get "The committee is almost full; ask the Crisis Staff to add new items". The rest is
   kept for the Crisis Staff alone, so a single delegate cannot lock the committee. This is not a party quota; there is no
   limit per party.

The sun/moon button in the top bar switches between light and dark themes, and **TR | EN** switches the site's language.
The language changes only the site's own text; you write titles and descriptions in whatever language the committee uses.

"Text size…" in the account menu enlarges the interface text and the map labels separately (Normal, Large, Larger). The
choice is stored only in that browser; nobody else's screen changes and nothing goes to the server. In presentation mode
the presentation scale sets the labels, and printed pages always use the normal size.

### Right-click and shortcuts

Right-click on the map (long-press on touch screens) to open a menu for whatever you clicked. On the empty map: add a
marker, text, range circle, drawing tools, paste and copy coordinates; on an item: copy, cut, duplicate, move to layer,
who can see it, status and delete; on a country: rename, color, Transfer territory, edit border, split and merge.
Delegates only see the options they are allowed to use.

Press **Ctrl+C** to copy the selected item, **Ctrl+X** to cut it and **Ctrl+V** to paste it where the mouse is (also into
a committee open in another tab). A pasted item takes its layer's visibility. **Ctrl+D** duplicates, **Delete** deletes.
In the Map panel the Crisis Staff moves the focused item row one place up or down within its layer with **Alt+↑** and
**Alt+↓**; the row's ⋯ button and right-click open "Move up", "Move down", "Move to top" and "Move to bottom". After a
click on a layer header (or with a button in it focused), **Alt+↑** and **Alt+↓** move the layer itself.

With the select tool, the Crisis Staff can pick several items with **Shift+click** (Shift+click an item again to drop
it); on touch screens "Add to selection" in the long-press menu does the same, and so do Ctrl+click or Ctrl+Enter on rows
in the Map panel. The selection panel on the right changes visibility, status, party and layer for all of them at
once; the Nudge buttons shift the group together, **Delete** asks first and then deletes them all, and **Esc** clears the
selection. Items on a locked layer and countries cannot be selected; delegates keep single selection. When a selected
item changes, the panel refreshes only that item's row; with 500 items selected, Nudge leaves the list and the focus
where they were.

With the select tool, Shift-drag from empty map or over a country to add every item fully inside the box to the
selection. Dragging one of the selected items without Shift moves them all together; Esc or the mouse wheel cancels, and
Ctrl+Z undoes it in one step. With several items selected, **Ctrl+D** and "Duplicate" in the panel copy the whole
selection in one step. A multi-item paste by the Crisis Staff is one step too, up to 500 items at a time. On a phone,
while "Multi-select" (Q) in the panel is on, tapping an item adds it to the selection or drops it.

### Splitting, merging and commands

Only the Crisis Staff does these; each one undoes in a single step (Ctrl+Z).

**Split unit** (D or the button in Properties): to turn a 10,000-strong division into 10 regiments or into platoons of
300, use the ready sizes at the top of the window (Corps, Division, Brigade, Regiment, Battalion, Platoon; editable), or
the "[n] equal parts" and "[n] per part" boxes. Each row of the table is a group of parts: count, name pattern
("{ad} {n}"), how to split (Equal share, Percent, Number) and badge. "Set one apart" takes a single part out of a row so you
can type its own number or percentage. The line at the bottom shows the total ("Total 10,000 = 10,000"). Unit types are
shared out in proportion and the total never changes. By default the main icon becomes a command and the parts are
attached to it; it can also stay as a unit with the remainder, or the first part can take its place. One split makes at
most 200 parts. The parts are placed around the main icon, at least the chosen distance away from existing icons and
from each other. They do not spread towards a nearby unit, and while there is free room they stay out of the parts of
another split; if the parts are moved outward or there is not enough room, the window says so. If you split and later
merge back, the unit types return in their old order.

**Merge units** (J): select two or more units. The window asks which icon stays, the name, and who will see it, and shows
the total. Only units of the same side merge.

**Commands (HQ)** can be placed as many times as you like, each with its own level: Army group, Army, Corps, Division,
Brigade, Regiment, Battalion, Company, Platoon, or a name of your own. Shift+K builds one from the selected units (the name
follows the level, for example "1. Ordu Komutanlığı"). To place one on empty map, use "Place" in the **Commands** section
of the Map panel or right-click. K attaches a unit or a lower command. A unit of another side is not attached, and the
window says so. The Commands section shows each side's tree. Double-clicking a command, or selecting it and pressing H,
selects every attached unit down through the lower levels. Y turns the link lines on and off.

**Massed attack and front battles:** select units or a command, press F and click an enemy icon (or "Pick from a list").
"Battle size" at the top of the battle window is the Crisis Staff's choice: **Small** (only the selection; the
default), **Command attack** (every unit of the selected command) and **Front battle** (when the target also
belongs to a command, every unit of both commands). Units can be taken out or added one by one or by command heading. A
side holds at most 120 units. The report title names both commands.

**Delegates** see their own side's tree like the Crisis Staff, but read-only: level, attached units and the strength they
are allowed to see. For that the command icon must be visible to that side ("Who can see it?"). The enemy's command links and
levels never reach a delegate, even when the icon itself is visible. Delegates cannot split, attach or attack.

**Shortcuts:** "?" opens the full, searchable list. The common ones: D split, J merge, K attach, Shift+K create a command,
H select a command's units, F attack, U ranged strike, Q multi-select, O focus the selection, N and Shift+N next and
previous unit, E last battle report, Ctrl+A units on screen, / search, 0 opening view, + and - zoom, arrows nudge the
selection (Ctrl+arrow pans the map). Ctrl+1..9 assigns the selection to a group, Ctrl+Shift+1..9 adds to it, 1..9 recalls
it; Alt+1..5 opens the tabs of the left panel.

### Undo and redo

Crisis Staff can undo their recent moves. The left-pointing arrow in the top bar or **Ctrl+Z** (⌘Z on a Mac) undoes one
step; the right-pointing arrow, **Ctrl+Y** or **Ctrl+Shift+Z** redoes it. Hover over an arrow to see which move it will
undo. On a phone only the undo arrow stays in the top bar; redo is in the user menu. Delegates and observers cannot undo.

Each browser tab has its own list. A move made in another tab or with another Crisis Staff account is not undone by your
Ctrl+Z. An undone change reaches everyone's screen. If someone changed the same field in the meantime, that part is left
as it is and the message says so. A change to another field is no obstacle: you undo the party's name, and the prisoners the
other desk took stay in place. When the history reaches its memory limit, the oldest step of the tab that takes the most
space is dropped: one desk advancing the date for a long time does not erase the small steps of the other desk. It is also left alone if undoing would show something to a party that could not see it
until now (a layer was made public meanwhile, a party joined a group, items were placed in a layer while it was hidden). A party's color is the exception: when a color change is undone, everything in that party's
color goes back with it, including what was drawn or painted in the meantime. If another party has that color too, either when something was drawn
or when the change is undone, only what the change itself had painted goes back; what was drawn later stays, since it is not clear whose it is (icons
follow their own party). Two desks can undo their color changes in any order and the original colors return; redoing everything brings back
exactly what was there before. "Apply results to the map" is undone as a whole or
not at all.

Not undone: sign-ins and groups (passwords included), bulletins and their images, taking a save point, simulations
and scans. The one exception: when a party's name or color is undone, the sign-in names and colors changed by that move
also go back; what you changed in the sign-in settings in the meantime, and a sign-in added after the move, stay as they
are and the notice says so. Going back to a save point or an automatic backup cannot be undone with Ctrl+Z and clears the
undo history. Each tab keeps at most 100 steps; every date advance is a step of its own; a very large move (such as a huge import) is not added, and you are told so. Inside a
text box, Ctrl+Z only undoes the typing in that box. Ctrl+Z and Ctrl+Y also work while the country status or the Excel
import window is open; close any other window first. While an area, line, arrow, split line, land transfer or measurement is half drawn,
**Ctrl+Z** or **Backspace** only takes back the last point, and the last vertex move while a border is being edited; the saved map is not touched. With no
points left the tool stays on.

The undo history is saved with the committee (`history/<committee>.json` in the data folder): after the server restarts,
the committee comes back from the archive or the page is reloaded, Ctrl+Z continues where it left off. If the browser
was closed too, the first tab opened with the same Crisis Staff account takes over the list; another Crisis Staff
account does not. At most 4 MB per committee is written to disk (only the changed fields of countries
and units are stored; with 215 countries and 2,000 units a monthly step takes about 150 KB); if it does not fit, the Crisis Staff is told once. A large move that is in the list but does not fit in
the file can be undone while the server keeps running, but after a restart that move and the ones before it are no
longer in the list. Project files, automatic
backups, committee copies and templates do not carry the undo history. The history file stays on the server and never
reaches delegates.

### Colors

A color is a party's identity: you pick the party, not the color, and the color comes from the party. A party's color is
set in one place, the folded "Advanced: color" row of its card in the Parties tab (pressing the plate opens it); icons
linked to that party are repainted by themselves. A new party, a new Crisis Staff account, each bulk-added line and a new
cabinet get their color by themselves: the least used of 22 distinguishable tones (light and
dark pairs that stay apart for color-blind eyes too), and once all tones are taken, the one furthest from the colors in
use. The unaligned grey is never suggested; the colors of older committees do not change. A party color that is not one
of the tones ("Other color…") is named "Custom color" everywhere; no color code is written. A
color carries no meaning of friend, enemy or any other relation. (Relations between parties live in **Parties and relations** in the War tab and never affect map colors.)
Whoever sees a party color knows whose the icon is; place an icon as "Unaligned" if its owner should not show. To put a
party in the legend, "Show in the legend" in its card's ⋯ menu writes the party's name and color in everyone's legend
(off by default).

On lines, arrows and areas, the **Party** chips on the right panel paint the item in the party's color; the item is not
linked to the party and does not count in battles or units. "Unaligned" is a neutral gray. A new line, arrow or area
drawn by the Crisis Staff starts in the color of the party chosen last. Delegates choose nothing: what they draw keeps
their own color. The legend shows parties only.

The country and province panel also asks for a party, not a color: the **Party** chips in the "Name and appearance" card
paint the country or province in the party's color (the party is not linked to the country), and "Unaligned" removes the
paint. A text label's color is in the folding "Advanced: text color" row; a new label still starts with light text and a
dark halo.

Clicking a party's row in the legend takes the map to that party's items. For the Crisis Staff these are the icons linked
to the party, the arrows, lines and areas painted in its color and the countries and provinces painted with its chip. Delegates and observers do not see the parties' army
data; for them the row finds the icons, arrows, lines and areas they already see on the map in exactly the party's color,
plain (no pattern, no custom color), and the countries and provinces painted with its chip. "No visible item" only shows
when there really is none.

Delegates do not read color names in the panel. On a unit of their own party the name of the party is written with "(you)". On any other
icon the party is named only if that party is shown in the legend and the icon has its color; otherwise only the color is there.

**Advanced: custom color.** If you need a color other than a party's, the folding "Advanced: custom color" row opens in
the icon picker and on the right panel. An icon given a custom color no longer follows its party's color. To separate
two groups from the same country, add a second color and a pattern there: split, striped or ringed for icons; hatched,
crosshatched or dotted for regions. There are no color tags in the interface; the color comes from the party. Items
linked to a color tag in older committees keep being drawn in the same color on the map and in KML.

### How do I do it?

Help > "How do I do it?" in the account menu explains tasks on short cards of three steps: for the Crisis Staff setting up countries,
adding a party, placing a unit, giving land and setting up a new country, battles, news, advancing the date, agreements, arranging the layers, saving and undoing; for delegates their country, the
other countries, the news and the map. "Show me" opens the place or marks the button and changes nothing. The "Who am I" window that a
delegate sees at the first sign-in has "My country" and "World" buttons, and writes no zeros when there is nothing to see. Its "Country"
line names the country the delegate plays; a delegate who is not linked to one reads that there, and why the treasury is hidden.

### Icons

The icon picker offers the Google My Maps icon set with the same look: 399 icons in seven categories and the 763 icons of
the classic My Maps set. On top of these, Zorby has more than 100 military and political symbols of its own: armoured
unit, infantry, artillery, missile launcher, drone, submarine, aircraft carrier, embassy, coup, assassination, refugee
camp, cyber attack and more. Every icon can have a party (its color comes from the party), container shape, size, unit size (Battalion, Brigade,
Division, Corps...) and a headquarters mark.

**The party when placing an icon.** When the Marker tool opens the icon picker, the first row of its bottom bar is
**Party**: chips for the parties that have an army (badge and name, in the party's color). "Unaligned" comes first, then
up to three parties you chose last, then the others. With more than eight parties a "Search parties" box shows above the
chips: typing filters them, Enter picks the first match, Esc clears the search. On the keyboard the chip group is a single
Tab stop; the arrow keys, Home and End move between chips, Space or Enter picks one. On phones the chips and the search
box are at least 44 pixels tall. You
pick the party, not the color; no button shows a color code. An icon placed with a party takes the party's color and is
repainted by itself when that color changes; so are the arrows, lines, areas, circles,
provinces and countries whose Party chip shows that party; one with a custom color, a pattern or two colors stays as it is. An unaligned icon is neutral grey. A party does not hide an icon: who sees
it still comes from the layer. The "Who can see this?" line under the parties says whether this party will see the icon, and "Show only to
this party" changes it in one click (remembered for that party in this tab). For units already on the map, select them together and choose
"Show to their own party" in the "Who can see this?" menu: each one opens to its own party only. "Place unit" in the Parties tab opens the picker with that party chosen and places the
icon so that only that party sees it. The picker remembers the last party in this browser; if that party was deleted,
"Unaligned" comes up. Shift+click places the last icon with the last party directly. Parties without an army (press,
observers) are not listed; if no party has an army, only "Unaligned" and "Add a party…" (opens the parties window) show.

On an icon that stands for a combat unit (infantry, tank, aircraft, ship) two rows appear under the party: **Unit** and
**How many?**. Building and note icons do not have them. This party's last unit of the same category, or else the first
suitable type in the committee that belongs to no other party, comes up selected; a type another party uses or another country makes stays
in the list but is not selected for you. Suggestions from the catalog stand next to them (those in service in the game year, if there is a
game date), starting with what the party's own country makes, and "Pick from the catalog…" opens them all; the
choice is yours. There are four number buttons that suit the type; type any other number in the icon's panel. The icon,
the unit type and the unit are placed in one action and one Ctrl+Z removes them together. "No unit" places only the icon
and stays selected for the next icons. The last choice is remembered in this tab: right-click the map (press and hold on a
phone) and choose "Place the same", or Shift+click, to place the same unit without the window.
A unit icon with a party gets a numbered name such as "Türkiye Tank 1"; if you type the name yourself, it is left alone. The
Crisis Staff and that party's own sign-ins see the number ("Tank 1"). Other parties read only the name of the icon ("Armour /
Tank"): they learn neither the name of the army nor how many units there are. The number of a unit that its own party cannot see either stays with the Crisis Staff.
Delegates do not get these rows: a delegate's icon takes their own party's color. Since a delegate's icon is not linked
to the party, it is not repainted if the party's color changes later.

The party of an icon on the map is changed with the party chips under the Appearance row of the "Name and appearance"
card on the right panel (on a plain marker too); for a command with linked units you are asked first what should happen.
In the Units section the party shows only as text. Areas, lines, arrows and range rings have party chips instead of a
color on the panel: the chosen party's color is copied to the shape, and the shape is not repainted if the party's color
changes later. With a multi-selection the Crisis Staff changes the party of the selected icons in one step with the
"Party" button (the color comes from the party, Ctrl+Z undoes it in one step). The menu has the same order as the
chips: "Unaligned", the up to three parties you picked last, then the others. Arrows, lines, areas and range rings in
the selection take the party's color too (they are not linked to the party, text is skipped); "Unaligned" turns grey only
a shape in a party's color, and a shape with a custom color stays as it is. A command with linked units and
a unit linked to a command are skipped on this bulk path; the menu shows how many, such as "(2 skipped)". Change those one
by one on the panel.

**The headquarters mark is only visual.** The "Headquarters" box in the icon picker or on the right panel puts a flag
(staff and pennant) on the top left of the symbol; the unit size badge sits to the right of the flag, and on a crowded
map the badge never covers the flag even when it moves to a corner. The war simulation, the command tree and the split
window do not look at this box: for a unit to count as a headquarters in combat and in the command tree, choose the
unit type "Headquarters / command". The box says "Visual only" next to it; hover over it for this explanation. On the right panel the "?" button opens the
same explanation under the box (on touch screens too).

My Maps symbols are fetched from Google the first time they are used and stored on the server. If the internet may drop
during the crisis, run "Download all icons for offline use" from the account menu beforehand.

### Moving from Google My Maps

In My Maps, open your map, choose "Export to KML/KMZ" and tick "Export as KML instead of KMZ". In Nomos Map, use
"Import KML / GeoJSON" from the account menu. Folders become layers and icons arrive with their exact code and color.
Tags such as `[DESTROYED]` or `[Disorganized]` in titles, and descriptions that only say `???`, become the item's status.
KML exported from Zorby can be loaded back into My Maps. Lines and areas that cross the 180th meridian (the Pacific) are written in one piece
with longitudes between -180 and 180, and land in the same place when imported again.

### Base maps

The default base map is "Political (dark)" or "Political (light)": a plain relief map with no country names or borders.
The app draws country names and borders itself from the committee's current state: when a country is renamed the new
name appears, and an annexed country's name and old border disappear. The base map picker is in the top-right corner of
the map. The others: OSM (down to buildings and house numbers), Esri
street map, satellite with roads and place names, topographic maps, a dark "command centre" view and base maps without
border lines. CartoDB Dark Matter no longer serves tiles without a key, so the dark view uses Esri Dark Gray. Settlement
names are a separate layer shown in the selected language. When the map credit is too long to fit beside the scale bar it folds into a
small © button; touch it to read it.

**Offline plain basemap.** "Offline plain (dark)" and "Offline plain (light)" in the basemap menu need no internet:
only land and sea are drawn, while country borders, names and settlement labels stay in place. If the map tiles cannot
load (no internet in the room, or it drops), the map switches to this basemap by itself and says so once; "Try again"
in the notice retries your chosen basemap. The switch is temporary: your choice is kept, and reloading the page tries
the chosen basemap again. The Crisis Staff can make the offline basemap everyone's default with "Make session default"
to spare a weak room connection.

### Province borders

The Crisis Staff selects a country and, in the "Province borders" row of the right panel, chooses Off, Crisis Staff
only or Everyone; this can be done for as many countries as needed. The provinces of an opened country appear on the
map as thin dashed lines. A province is clicked, selected, renamed, painted (fill and outline), labelled and hidden like
a country, with the same panel, the same "Who can see this?", the same "Publish to everyone" and the same Undo. A
province change carries visibility like a country change: a delegate sees only the changes open to them, and a delegate
who cannot see the change sees the original province. A painted province stays on the map even after the country's
province borders are closed. A province's border and capital cannot be changed; splitting, merging, territory transfer
and border editing are for countries. Countries with a single province do not show the row.

The data is Natural Earth 10m admin-1 (public domain), stored as separate simplified files per country under
`public/data/admin1/` and loaded only when needed: no province file is downloaded when the page first opens. The files
are regenerated from the raw file in `raw/` with `node tools/admin1_data.mjs`.

### Updates and the crisis bulletin

The **Updates** tab in the left panel is open to everyone. At the top, the Crisis Staff's short announcements (the crisis
bulletin) are listed newest first. The Crisis Staff writes them in this tab, chooses who can see each one the same way as
for items (Everyone, Crisis Staff only, Selected parties), and can edit or delete them later. Delegates can only read the
bulletin; they cannot reply. Below it, "New on the map" lists the items and country changes that became visible, changed
or are no longer visible since your last look; "Show on map" goes to the item and gently highlights it for a few seconds. What you have
seen in this list is remembered in this browser, and the list starts empty the first time you sign in. When only who can see an item
or who can edit it changes, those who already see it get no news; whoever sees it for the first time finds it as "New". Tapping a web
address (http, https) in a bulletin or in the description of an item or a country opens it in a new tab. Four or more countries changed
in one action, such as countries painted during setup, take a single row.

For delegates and observers, bulletins sit above the World section while any of them is unread. A bulletin counts as read
once it has been on screen for a few seconds and then leaves the count; nothing moves while you read, and the usual order
returns when you close and reopen the panel. A delegate who joins later finds the bulletins they have never opened
unread; what was read in the same browser does not become unread again.

**World.** The "World" section of the Updates tab shows, like the world screen of a strategy game, every
country status you can see as a tile: the country's map color, its name, a stability meter (color, the words
"good / watch / risk" and an arrow for the last change), the treasury and the direction of its last change ("rose", "fell") and GDP.
Amounts are in the country's own currency, with the value in dollars below when its rate is known. Tiles sort by
stability, treasury, GDP or name; treasury and GDP are compared in dollars and countries without a rate come later; six
show at first and "Show all" opens the rest. Tapping a tile brings the map to that country and opens its status. Below,
"World news" collects quietly: a country whose stability changes ("Botsvana stability High ->
Moderate") or whose treasury turns ("treasury started to fall") gets one line (a direction learned for the first time is not
news, only a known direction that turns); there is no notification or sound, and the news lives only in this tab's
memory. When the date moves on, the Crisis Staff sees a "Write a bulletin" button here and in the date notification: the main news
of the month (countries whose stability changed, whose treasury went into the red, whose currency or prices were shaken or whose
economy started to shrink) goes into the bulletin box as a bilingual draft. The draft holds only what everyone can see; you edit it,
choose who can read it and send it. Going day by day, the draft builds up for as long as a month. The section shows only what is already open to you: secret sections, treasury movements, facility figures and
base income and expenses never appear here. The second tab of the section, "Exchange rates", is the rate board (see
"Currency, exchange rates, debt and the linked economy" below). The country of your delegation is marked "Yours". The
section folds; it starts open for delegates and observers and closed for the Crisis Staff (so the bulletin box stays on
top), and the choice is remembered in this browser. "Post to bulletin" in a battle report puts its news text into the
writing box, and the "Compare" window of a save point in the History tab does the same with a summary of what changed
between two save points. The "Country statuses" part of that window goes country by country: stability, treasury, GDP, inflation,
growth and the value of the currency; only the public ones enter the bulletin text. You choose who can see it before publishing. Bulletins are kept in backups and project files
but not in save points: going back to a save point leaves the bulletin as it is.

The Crisis Staff sees how many parties have read each bulletin ("3 of 4 parties have read it"); clicking the summary
shows each sign-in's status and time. A bulletin counts as read for a party once it has been on a delegate's screen in the
Updates panel for a few seconds (at least 1.5 seconds, at least half of the card) while the tab is in front. Opening the
panel or seeing the notification bubble does not count. When a bulletin is edited, earlier reads show as "read an
earlier version". Only parties that can see the bulletin today are counted; the Crisis Staff and observers are not, and
a bulletin open only to the Crisis Staff shows no such line. Delegates do not see who has read what; the "Who am I"
window only tells them that the Crisis Staff sees this. Reads are kept in the committee file and in automatic backups,
not in project files or templates.

The "Source" chips in the writing box say in one tap where the news comes from: Crisis Staff, Newspaper, UN or Leak. None is
chosen at first; pressing the chosen one again clears it. The title of the card and of the presentation card follows it ("Newspaper
report", "Leaked information"). Everyone who sees the bulletin reads its source too. Prepared updates can have one as well.

The news text of a battle report names the nearest settlement ("Clashes ... near Palmyra"; at most 60 km away). When the place of the
defending unit is not public, the name is left out; the report shows an "Add the place" button and you add it if you want to. News with
civilian losses names where the losses were; if the defending unit is not public, the report reminds you.

A bulletin can carry images too. With "Add image" under the "Add: image, location" line of the writing box, by drag and drop or by pasting, the Crisis Staff
attaches up to 4 images to a bulletin: PNG, JPEG, WebP or GIF, 15 MB per image, 300 MB per committee in total (the limits
change with `ZORBY_MEDIA_MAX_MB` and `ZORBY_MEDIA_TOTAL_MB`). A bulletin may consist of images only. The parties who can
see the bulletin see its images. Clicking a thumbnail enlarges it; "Download original" hands over the file exactly as it
was uploaded.

The "Remove location and device details" box in the writing box is on by default: the location, date and device data
inside JPEG and PNG photos (EXIF, XMP, IPTC, comments) are removed in the browser before upload. The picture is not
recompressed and keeps its quality; only the orientation is kept so the photo does not turn sideways. WebP and GIF files
are left alone. With the box off the file is uploaded byte for byte and its data reach whoever downloads it. The choice is
remembered in that browser.

Images are not part of project files or automatic backups. To move them, tick "Also download the images" in the
"Download project file" window: the bulletin images download as a separate .zip file (not encrypted). In the new
committee opened from the project file, choose "Upload image backup" in the user menu as Crisis Staff and give it that file;
the server checks it and attaches the images to their bulletins again. Image-only bulletins come back too.

**Prepared updates.** The Crisis Staff can prepare a development before the session and publish it with one click during
the session. Only the Crisis Staff sees the "Prepared updates" section of the Updates tab. "New prepared update" switches
the writing box to package mode: the note, images, location and audience are written as for a bulletin, but saving does
not publish anything. The package is created on the first save; if you cancel, nothing empty is left behind. A draft already in the box becomes a package with "Keep as prepared". The "Settings" window holds a
title that only the Crisis Staff sees, the items, country changes and layers to reveal ("Add the selected item" takes the
selection on the map) and "Take a save point before publishing". Under "What should happen to countries on publishing?" you
can add up to five ready-made events (an oil shock or a strike, chosen as in "Start an event"): they start together with the
bulletin and delegates learn nothing before that. "Publish" first opens a confirmation that says who will see it, what will be
revealed on the map, what will happen to countries and what will be skipped. After confirming, the bulletin goes out, the listed
items open to the bulletin's audience and the package leaves the list. Revealing only widens an audience; it never narrows
an item that is already visible. Publishing cannot be undone, and nothing is ever published on a timer or by itself.
Packages are kept in automatic backups and project files but not in save points. Package images are not part of project
files or the image backup; in a committee opened from a project file the package arrives without its images.

**Agreements and decisions.** This section of the Updates tab keeps ceasefires, peace, alliances, sanctions, trade agreements and UN
resolutions with their dates. With "Record an agreement" the Crisis Staff chooses the kind and the sides (or countries); a short
text and an end date are optional. The "What will change?" lines are written before you put it into force: a ceasefire, peace or
alliance changes the relation of the parties in the War tab, and sanctions or a trade agreement change the tie between the
countries, in the same step. With "Change the relation on the map too" switched off it is only recorded. Ctrl+Z undoes all of it
together. A ceasefire or peace never breaks two sides that are already allies.

You choose who sees it as for a bulletin; the default is the sign-ins of the sides concerned. They read the names of the sides and
the text and cannot change anything. If one side is a country they cannot see or that was deleted, the record is never
sent to them; the card says so. A sanction or trade
tie also stays on the country screen of everyone who sees both countries. An agreement whose time is up does not end by itself: the
desk is told, and you choose "Extend" or "End". Ending it says what the relation turns into (a ceasefire becomes Hostile, an alliance
Neutral, the sanction or trade tie is removed); a relation that another agreement still covers stays. The record stays under "Ended".

**Upcoming tasks** (Crisis Staff only). On the same tab, vehicles whose repair will finish, wounded who will return, debts falling
due, agreements about to end, units on their way and the reminders you write with "Add a reminder" are in one list, by game date. The
box that opens from the date, and the "Advance the date…" window, say what falls due up to the day you are going to. When the day
comes there is a notice and the row has a single button: Repair, Bring back, End, Move, Done. Nothing happens by itself; only a debt
is still paid on its own and the list just mentions it. Repairs and wounded are not listed when the repair time in the balance
settings is 0, because nothing has to wait.

"How many days to a place?" is in the right-click menu and the panel of a unit. Click the destination on the map and it suggests a
number of days from the distance and the slowest unit (game figures such as 30 km a day for infantry, 60 km for tanks, 600 km for a
warship; straight line). You can change the number. "Remind me" does not move the unit: on that day a "Move" button appears in the
list. Delegates cannot see the list, the reminders or the destination anywhere.

Agreements and reminders are kept in backups, project files and save points, and returning to a save point brings them back as they
were. A template keeps the agreements; it keeps the reminders only if the game date is taken too.

### Notifications and sound

When a new bulletin arrives, a short alert sound plays in the browser; on phones that support it (Android), the device
vibrates. Sound is on by default; since browsers do not play sound before an interaction, it starts with the sign-in
click or the first tap on the page. A system notification can also be shown while the tab is in the background or the
window is not focused: open "Notifications and sound" from the account menu and press "Ask for notification
permission". The same window turns sound and vibration off, and "Try the sound" plays it once. Tapping the notification
brings the app forward and opens the bulletin. Delegates and observers see a short hint leading to this window a few
seconds after signing in, once per browser.

- A delegate is alerted only for bulletins they can see. The notification never contains the bulletin text: only the
  committee name and the number of new bulletins.
- The Crisis Staff does not hear a sound for its own bulletins; it does for bulletins from another Crisis Staff account.
- System notifications work only on a secure connection: the shared https link and the address of this computer itself
  (localhost). On a local network http address (Wi-Fi) only the sound plays.
- On iPhone and iPad, system notifications work only in an app added to the Home Screen (Share, Add to Home Screen;
  iOS 16.4 or later). In a Safari tab the sound keeps playing.
- The app alerts you while it runs in an open tab; with the phone locked or the browser closed, notifications may not
  arrive.
- Settings are stored only in that browser and nothing is sent to the server. The notification worker
  (`public/sw.js`) does not cache pages or intercept requests.

### Running the session: the room, advancing the date, phones

The **Invite** window in the top bar also shows the join address as a QR code, so delegates can scan it with a phone.
"Presentation mode (projector)" in the account menu hides the panels and shows public content only; it stays on when the page is reloaded. The presentation
header carries the committee name, the game date, the clock, the icon scale (1x, 1.5x, 2x) and a QR button; a newly
published public bulletin appears as a card for a few seconds. "Print the map…" (Ctrl+P) sends the map to paper or PDF.

The presentation screen can be driven from another tab. While the projector tab is in Presentation mode under a Crisis
Staff account, the other Crisis Staff tabs show a chip in the top bar with the number of connected presentation screens.
"Send my current view" in that chip moves the projector to where you are looking, and "Close the card" closes an open
bulletin card. "Send to the presentation" in the saved views menu and "Show on the presentation screen" on a public bulletin card
reach the same screen. Commands go only to Crisis Staff tabs in Presentation mode; delegates' maps do not move. The whole
room sees the position you send, so pick a spot that does not give away a hidden item.

Touching a country on the presentation screen opens a large card in the bottom left corner: stability, treasury, GDP and
unemployment or inflation. The card shows public values only; a secret section, the monthly net and the playing party are not on
it. It follows the date and closes when you touch the same country, an empty place or the X.

When the crisis team has more than one member, the map shows who is working on what. When one Crisis Staff member selects
items, the others see a small chip with that member's name next to those items; if you select the same item, a note
appears in the right panel. This is information only: it does not lock the item and nothing is saved. Delegates,
observers and the presentation screen never see the chips.

The Crisis Staff starts a countdown from the clock chip in the top bar (1 to 180 minutes, optional label), extends it or
stops it. Delegates and the presentation screen see the countdown too; only the Crisis Staff can change it. On a phone
the chip floats over the map. The committee name in the top bar stays readable while the countdown is on: on desktop,
when space runs out, the bar first hides the clock and save labels, then step by step the brand name, button labels and
the logo (with the demo committee's name, at least 142 px were left for the name at 1280 px). On phones, if the name
does not fit between the right-hand buttons, it moves to a second line of the top bar and is shown in full.

Up to three bulletins can be pinned in the Updates panel; pinned bulletins stay at the top of the list. The browser tab
title shows the number of unread bulletins.

When you move the game clock forward, "Advance the date…" in the History tab (also in the account menu) gathers four
jobs in one window: take a save point, advance the game date (1 day by default, with "+1 day", "+1 week", "+1 month" and "+3 months" buttons), pick the time of day and the weather,
and compare with the previous save point and put the summary in the bulletin box. The suggested name looks like
"Save point 4" ("Kayıt 4" in Turkish); the number also continues from names such as "Tur 3 sonu" in older committees.
Each step has its own checkbox. If one fails, the finished steps stay marked "Done" and "Apply the rest" carries on. The
summary is not published: it arrives in the compose box as a bilingual draft whose visibility starts as
"Crisis Staff only". Undo reverts the date and the conditions; the save point stays. If the committee has country
statuses, the window shows the note "Treasuries update by themselves with the date": the treasuries are processed as the
date moves on, with no separate step; where the linked economy is on, GDP, population and levels change too (see
"Country status and economic facilities" and "When the date moves on" below).

**Save point player** (Crisis Staff only). "Play save points" in the "Save points" header of the History tab, or the eye
button ("Preview") on a save point row, shows the save points in order, read-only; the live map does not change and
nothing is sent to anyone. Move with "Previous" and "Next", the left and right arrows, PageUp and PageDown (presentation
clicker), Home, End and the "Go to save point" list; the last step, "Now", is the live state. Leave with Esc or "Exit".
While previewing, editing, undo and printing are off; the War panel shows the live state. In presentation mode the strip
does not show save point names ("Save point 2 of 3") and only what is public both in the save point and today is shown.
Bulletins are not stored in save points.

The **Tally** section of the War tab adds up losses, killed, wounded, captured, vehicles and civilian losses per party
from the battle reports applied to the map. You choose the range: whole session, since the last save point, between
two save points, or a game date range. "Enlarge" opens the table in a window; "Post to bulletin" puts a neutral summary in
the compose box as a draft. The closed heading gives people and vehicles lost in one line, and a column that is zero
throughout is not shown. The counts include losses of hidden units, so choose who can see it before publishing.
Aircraft from a carrier with a chosen air wing that are shot down or lost with their ship count as vehicles lost for the
ship's party; the abstract air wing is not counted, since its losses are not permanent. The crews of lost vehicles, aircraft and
ships are part of the people lost; a line under the table says how many.

The list keeps the latest 50 reports in full. Older applied battles stay under "Older battles" with their date, parties and total
losses, and the tally and the chronicle keep counting them. The chronicle also gives each party's personnel and vehicle losses per battle. An old report that was never applied is deleted without a trace.

In the Parties tab the Crisis Staff gives a party an opening view with "Use this view as their opening view" in that
party's ⋯ menu. The delegate's map opens there on first entry, and the "My area" button at the bottom right returns to
it. The delegate sees this location, so pick a place that does not give away a hidden item. The "Saved views" button in
the same corner gives the Crisis Staff bookmarks (up to 20), and keys 1-9 jump to the first nine while presenting. Saved
views are never sent to delegates.

A bulletin can be attached to a place or an item: "Use the map centre" or "Link the selected item" under "Add" in the compose box,
or "Attach to a bulletin" in the map's right-click menu. The card then shows a "Show on map" button. For a bulletin
linked to an item, only parties who can see that item get the button; if the item is hidden, the location is not sent
either.

On a phone, delegates and observers get two large tabs at the bottom of the screen: Map and Updates. The number of
unread bulletins sits on the Updates tab as a badge. On a touch screen the back button closes the open window; with no window open it
goes to the previous page as usual.

An item placed by a delegate with editing rights is seen only by people using that sign-in and the Crisis Staff until the Crisis
Staff shares it with others; the item's panel says so.

### Country status and economic facilities

The country status (formerly the "Government sheet") keeps the economy of a real or fictional country, its welfare,
institutions, foreign relations, cabinet and political parties in one place. Real countries can start with the official
population and economy figures of the World Bank; the list of currencies and the starting rates are official too. From the
first day on, everything is the committee's own scenario: interest, debt and the linked economy are calculated from these
numbers, and they are not estimates for a real country.

Only the Crisis Staff creates and edits a country status, but everyone can see it. Click a country on the map and press
"Set up the country status" in the "Country status" section of the right panel (the panel of a new country born on the map has the same
section). The window asks "How should this country start?" and shows four steps. None of them needs typing:

1. Currency. The country's own currency and its rate are already chosen; "Change" opens the list. For a new country the
   button is called "Create a fictional currency".
2. Country type and size. For a country with official data the first card is "Real data", and it comes selected (see
   below). The ready types: "Rich industrial country", "Middle-income country" or "Fragile country"; small (5 million),
   medium (30 million) or large (120 million people). The choice fills about 60 fields that fit each other: population,
   GDP, income and spending, treasury, debt, trade, wages, interest, tariffs, age structure, levels.
3. Who plays it? The party with the same name as the country is already chosen; pick another one or "Nobody". The
   sign-ins of that party become the delegation of the country: they see its treasury and the "Why?" page.
4. Fine tuning. GDP, inflation, unemployment rate, debt / GDP, stability and treasury move with minus and plus buttons.
   With real data this step is replaced by "It will start like this": the opening values and their years.

"Done: set up the country" creates the country in a single change (Ctrl+Z undoes it in one step) and switches the linked
economy on. So a country takes three clicks: type, size, "Done". Every step can be skipped; pressing "Done" right away
creates the country with its real data or, if there is none, as a middle-income country of medium size. The values of the ready types are fictional starting points chosen for game balance. If the
currency has no rate, amounts are suggested on a dollar scale and the screen says so. Two small paths sit below:
"Start blank" opens the Economy page under "All data", and "Import from Excel…" reads the committee's file. A country
started blank comes into being when you fill in the first field.

A new country owes part of its debt in dollars: 40% in a middle-income country, 30% in a fragile country. The total debt
and the monthly net stay the same, but a falling currency makes the burden heavier, and high inflation does not erode a dollar debt. A rich country, a country whose
currency is the dollar and a country without a known rate have no such item. Relations with the other countries that have a
status start neutral (5/10) and no rows are written; if another country had already scored this one, the new country starts with that score.

**Real data.** 215 countries and territories can be set up with the latest official World Bank values: population, GDP,
growth, inflation, interest, trade, budget, debt, workforce, health, education and governance scores. The figures ship with
the program, which downloads nothing while it runs. The year is written next to each value; the "Why?" page opens with
"Start: 34.9% · World Bank, 2025", and "All data" shows the same note under the field. "Sources" lists every indicator, the
years and the licence. Levels are the official score turned into a step of the game, and both are shown.

A field without an official value is not estimated: it stays empty. No country publishes its treasury, so that dial says "No
official value"; "Use game value" fills it in one tap and "Enter" asks for the amount. "Fill only the treasury and budget" fills the
treasury, monthly income and spending; "Fill the empty fields with game values (n)" fills them all from the ready type of the
country's income group, scaled to its own GDP. "Fields without an official value" on the setup screen asks the same: "Treasury and
budget only" (selected at first: the treasury is what gives spending a result and what the delegate sees), "Leave empty" and "Fill
them all". Such a field is marked "game value".

Where GDP is not published (North Korea, for example) the monthly budget is filled balanced. An empty treasury stays empty until you give it an amount. The whole monthly shortfall, reinforcement and disaster costs and a debt that
falls due go into the domestic debt; a surplus does not add up. Aid or a loan paid into an empty treasury shows there and is spent first; when it
runs out the shortfall goes into the debt again. Where the total debt is not published, what is borrowed during the game is
counted on its own: the debt ratio says "external debt and ₺... borrowed since the start", and only the part above the usual debt carries interest, added to the debt at the start of the month. Where
external debt is not known either and the treasury is in the red, it says "only the overdraft is known".

An empty level (such as port access or social services) stays empty on the screen but still has results: the engine treats it as
"Moderate", only to measure change. So trade, growth and stability move in a country whose port is blockaded, that goes through an epidemic or
gains a facility, and the "Why?" line says "its starting level is unknown". Entering the level for the first time moves no other number.

Most countries start with a deficit. The monthly gap of the first day is covered by new debt every month and shows in the
monthly net as "New borrowing"; what is borrowed never exceeds the real shortfall of that month (higher taxes first reduce borrowing), and any
later change comes out of the treasury and, once that is empty, goes into the domestic debt. Where the opening deficit is above 10% of GDP (Ukraine, for example), the part
above it is the line "Foreign support (game value)" and is not added to the debt. With "Change…" under the monthly net the Crisis Staff lowers it, raises it or
switches it off; the shortfall then comes out of the treasury. Public spending follows the opening growth per person: without events a country does not grow rich by itself.
The average rate on the debt also starts at its real
value and moves by as many points as the interest rate does.

On a country set up earlier, "Switch to the real data…" shows what will change and asks first: fields with an official
value change, while the treasury, the lists and the currency stay. If the country comes from another size, values without an
official figure, such as wages, the debt limit, income and the number of employed, are scaled to its new size. Each step is undone by one Ctrl+Z.
Places without data (Taiwan, the Vatican, Western Sahara) use the ready types, and the screen says why. For a new country, or one whose
land changed, the real data is worked out from the share of the land it holds; sizes such as population and GDP say "game estimate" instead
of a year, and the source line names the countries whose data was used. A
country whose currency has no known rate is set up in dollars. If the game date is before 2015 a ready type comes selected;
the real data can still be chosen. Delegates see the years and the source but cannot change anything, and the source of a
secret section does not reach them.

**Set up the countries.** All countries of the committee are set up in one window: "Set up the countries…" in the World
section of the Updates tab, the second task of the getting-started card while there are no countries, or "Set up several countries…" on the setup screen of a country. The countries come by
themselves: a party with the name of a country, a country with units or facilities on the map, a country whose provinces
or border changed, and new countries born on the map. Any other country is added by name: the full name comes first, Enter adds it, and the new
tile goes to the top of the list. Short and official names are found too ("DPRK", "Islamic Republic of Iran").
"Add their neighbours" adds the land neighbours of the chosen countries, "All countries" adds every country with official data, and "Remove the added ones" takes both back. Each country is a tile; its type and size change
as you tap them, and the party that plays it is picked from a list. A country with official data comes with
"Real data" selected and shows its population and GDP on the tile; the others start as middle-income and medium, and the app
suggests no type for them. "Apply to all" gives every chosen country the same type and size, and holds the "Fields without an
official value" choice. A country that already has a status is listed under "Ready" and does not change, unless you use
"Switch to the real data…" on the same line. "Set up n countries" is a single change
(at most 250 countries), and Ctrl+Z undoes them all at once. "Paint in the party color on the map" comes ticked: a new country shows in the color of the party that plays it, and everyone
sees it. No color is asked. For countries set up earlier, "Paint in party colors" on the "Ready" line does the same; a country you painted by hand does not change. A province that changes hands takes
the color of its new owner.

**Suggestions for the desk.** At the top of the Updates tab, only when needed and only for the Crisis Staff, two lines appear. "Link to
its country" links the parties that carry the name of a country they do not play (it is in the Parties tab too; a party marked
"No country" is not suggested). "Fill the treasury and budget" fills the real countries whose treasury or monthly budget is empty. Each is undone
by one Ctrl+Z; "No" hides the line for those countries in this browser.

**Who plays it?** On a country that is already set up the same choice sits at the top of the Status screen; "Change"
opens the party buttons. When the party changes, the sign-ins of the old party leave the delegation and those of the new
one join; sign-ins added by hand under Settings stay. "Nobody" empties the delegation. A sign-in added later to a party
that plays a country sees that country by itself; one that leaves the party or moves to another no longer does. A
delegation given through a cabinet is not touched. A sign-in added to a party that is only linked to the country by hand,
while its other sign-ins are not in the delegation, does not see it either; the first sign-in of a linked party without any
does. If the other desk moved sign-ins in the meantime, Ctrl+Z brings the party back with its sign-ins of today.

Once it exists, everyone outside the Crisis Staff (delegates, observers, the presentation screen) can read the country
status. On the panel of a country without a card, delegates see "The Crisis Staff has not set the status of this country
yet." The "Who sees how it looks on the map?" box in the country panel covers only the name, color and border on the map;
who can read the country status is written separately in the summary.

The panel of a country with a card starts with a short summary: a strip in the country's map color, the delegation, a
currency chip ("₺ TRY · 1 $ = 40 ₺"; tap it for the last change and the "Exchange rates" button), four dials, up to
three warnings and right below them "Open the country status". Under that comes the "Affecting this country" list (up to
five rows; clicking a row shows the icon on the map). A delegate in a delegation can press **My country** on the right
of the top bar to bring the map to their country and open its status; the Crisis Staff, observers and delegates without
a delegation do not see this button.

**The status screen.** The window always opens on a single screen, with no tab strip. From top to bottom:

- Header: the country's name, its map color as a strip, and the delegation.
- Dials: Treasury (with a monthly net arrow), Stability, GDP (with a growth arrow), Unemployment rate or, if that is
  missing, Inflation, Debt / GDP (with the foreign share) and Exchange rate ("1 $ = 40 ₺", with an arrow for the last
  change). An empty dial is not drawn (on a country set up with real data the Crisis
  Staff sees it as "No official value"). The treasury is different: it is there even when empty, and the delegation reads "Not entered by the
  Crisis Staff yet" and what comes in or goes out each month. A dial that started from an official value shows its year; once the game changes the value, "game estimate" takes its place. A new country made from provinces never shows an official year; a country that uses the dollar has no exchange rate dial.
- Warnings, at most three: such as "The treasury runs out in 4 months", "Port is damaged: income and effects
  halved", "Corruption very high", "Close to the debt limit: 85% used". Tapping a warning opens the matching tile; a
  facility warning closes the window and shows the icon on the map. The rest show as "+2 warnings".
- Taxes and public spending (while the linked economy is on; only the Crisis Staff changes them): five steps from "Very low" to "Very high". The effect of one step up
  and one step down is written below. The same levers are on the "Economy and treasury" page.
- Next to the warnings, only when there is something to show: occupied or blockaded facilities, political turmoil and
  refugees hosted. The Crisis Staff and the country's delegation see the last two.
- Monthly net: three large figures (at the top of the window for a delegate), "Comes in each month", "Goes out each month" and "Left at the end of the month" ("Added to the debt
  each month" when the treasury is empty), seen only by the Crisis Staff and the country's delegation. Below them the items: income,
  facilities, tariffs, interest received and new borrowing on the plus side; spending, the army, domestic and foreign debt
  interest on the minus side; a line for occupied provinces if there are any. Each has its own amount.
- Three closed sections that show a summary and open when tapped. "Interest, tariffs, wages and exchange rate" (Crisis Staff
  only): what a button will do is written before you press it, for example "Interest rate +0.25 pts: inflation -0.06 pts".
  "Debt" and "Sanctions and agreements" are explained separately below. While the linked economy is off, a "Switch on" line
  sits above them.
- Group tiles: Treasury, wages and ownership; Growth and prices, Trade, Population and workforce, State and security,
  Infrastructure, Production, Social life, Crime and exploitation, Health, Population structure. A tile shows the
  group's overall state on one bar and its weakest field ("weakest: Rail transport"). Tapping it opens it; the fields
  show as large numbers and gauges. Empty fields are not drawn. The Crisis Staff sees a chip such as "Missing: 3" on a
  tile; it opens the empty fields with ready values, so they can be filled without going to "All data". Groups with no
  value at all wait as chips in the "Empty groups:" row below.
- Headlines: the last three events and the latest effect notifications, newest first. Effect notifications live only in
  that tab's memory and are gone after a page reload.
- Affecting this country: the icons that affect the country.
- At the bottom, "All data": Economy and treasury, Society, Politics, Events and, for the Crisis Staff, Settings. These
  are the detailed entry pages; the "Status" button brings the screen back.

**Color and direction.** Every field has a direction: high is good (stability, education), high is bad (corruption,
inflation), or neutral. Gauges are green, amber or red by that direction. Color is never alone: "good", "watch" or "risk"
is written next to it. A neutral field stays grey. The system picks these colors; nobody is asked.

**On a phone.** The same screen comes shorter. Taxes and spending, the last date step and the other sections start
closed and open on touch (the monthly net is open for a delegate); tiles stand in pairs. The effect of a lever is written with arrows instead of numbers ("monthly net ▲
growth ▼"); touching the arrows opens the figures and the reasons.

**Trend.** When the Crisis Staff changes a number or a level, the old value is kept. The dial and the tile row then show
▲ or ▼ and a note such as "was Moderate". Only the last change is kept. No arrow appears for values written before this
version, for a field entered for the first time, for text values and for values imported from Excel. The treasury's
arrow comes from the monthly net. The trend of a secret section is secret too.

**Course over time.** As the game date moves on, five indicators of the country (stability, inflation, growth, treasury, GDP) are
kept at the start of every month. A small line and the starting value sit under the dial; tapping it opens the large line:
"Since 15/01/2026: 34.9% → 37.9% (+3 points)", the highest and the lowest month and, if you want, all months. Each month can be
read with a finger, the mouse or the left and right arrow keys. At most the last 60 months are kept. Everyone sees only the
indicators open to them: the line of a secret section is not sent, and if the section is opened later, the months that passed while
it was secret stay blank; the same goes for a country that was hidden on the map and is revealed later. If the treasury movements are secret, so is the line of the treasury. Ctrl+Z undoes the line too; if the date is moved back and "Continue from here as they are" is chosen,
everything after that day is dropped. The line of a country switched to the real data starts again.

**Editing by the Crisis Staff.** Every number has its unit next to it; you never type "%", "₺" or "a year". The dials
and tile rows have minus (-) and plus (+) buttons: one step on a level; on a percentage it depends on the field (0.5
points for inflation and growth, 0.25 for interest); about 5% of the value on money and people. Shift+click takes a big
step and holding the button down speeds up. The pencil button opens a box for the exact number; the box accepts numbers
only, and for money and people the chips "K", "M", "B" and "T" choose the scale (typing "12M" works too). An empty field
shows "ready:" chips instead: 2%, 6% or 15% for inflation, 30% or 60% of GDP for debt, and so on. One tap writes the
value. The "..." menu of the status screen holds "Add to / take from the treasury…", "Process income and expenses
now", "Treasury ledger" (opens the treasury movements) and "Import from Excel…". Delegates and observers see the same
screen read only: no minus, plus, pencil, ready chips, levers or "...". On a phone (below 720 px) the screen is one
column, the dials sit in pairs and the buttons are large enough for a finger.

There is no separate save: the field you type in is sent by itself after 600 ms and changes only that field. If someone
else takes a loan or advances the date while you are typing, both stay. Changes made while offline are kept and sent when
the connection returns; if someone else changed the same field meanwhile, only that field is not sent and you are told
so. If two people change the same list row, the later one wins and is told so. On the "All data" pages:

- A large number is shown in readable form next to the box as you type ("60,000", "= ₺1.2bn"), also for unit counts, prisoners and
  facility amounts.
- Number boxes accept thousands separators ("1,500,000", "1 500 000"); in the English interface the decimal mark is a
  point ("12.5"). In unit, aircraft, prisoner and split counts both separators mean thousands: "60.000" and "60,000" are sixty
  thousand. Short forms such as "12M", "1.5B" and "300K" are read too. Text that is not a number is not saved and
  the box says "Numbers only"; use "The committee's own rows" for explanations. A text value from an older committee
  ("8-12%") stays as it is, is marked "text value", and the numbers in it become one-tap buttons.
- A value that follows from other fields (trade balance, unemployment rate, number of employed, dependents and so on) is
  shown by itself with the word "calculated"; "Type by hand" lets you overwrite it. When icons have an effect, the rates
  use the values shown.
- Shares that add up to 100 (age structure, urban population, foreign ownership) are a single bar you drag; age has the
  ready choices "Young", "Balanced" and "Ageing".
- Four fields that used to be text (life expectancy, working day length, rural / urban population, domestic / foreign
  ownership) now have a number. The old text is not deleted: it stays below the number as "old note", with
  "Turn into a number" and "Delete the note".
- Levels are a bar of six segments: None, Inadequate, Low, Moderate, High, Very high. Pressing the selected segment
  again clears the value. On the Society page fields sit in folding groups ("Infrastructure 5/7"); "Only filled fields"
  hides the empty ones and "+ Add a field" brings one back.
- Lists (foreign relations, regions, cabinet, political parties, security institutions, events) let you add, delete and
  move rows up and down. A foreign relation row whose name is a country name in either language (for example "Namibia"
  or "Namibya") is linked to that country on the map; any other name stays a free name. Relation scores go from 0 to 10.
- "The committee's own rows" at the end of each field section hold information that is not in the catalogue as a label
  and a value.
- Settings (Crisis Staff only): Delegation, Secret sections, the note everyone reads, and "Delete the country status…".

**What stays hidden.** Everyone outside the Crisis Staff sees the country status; the old "Who can see the sheet?"
picker is gone. The parties chosen under Delegation in Settings are this country's delegation: they read the whole card
and the facility figures, and they cannot edit. Sections ticked under "Secret sections" are seen only by the Crisis
Staff and the delegation; if the economy is secret, the base income/expenses, the treasury movements and the debt items
are secret too. If welfare is not secret, rivals see the current value of stability but not its cause (the effect of
icons). The list of treasury movements (the treasury ledger) is always seen only by the Crisis Staff and that country's
delegation; other parties see the treasury and the debt only roughly (a treasury of "~120bn" instead of 123.4bn, a debt of "~10.7tn" instead of 10.72tn), so the
cost of a hidden army cannot be read from either; over a long game the trend may still give a vague idea. A delegate never gets the card of a country they cannot see. In
older committees, cards set to "Crisis Staff only" or "Selected parties" open to everyone when this version arrives;
close any section that should stay hidden under "Secret sections".

When an icon on the map is linked to a country, it affects that country's status: it brings monthly income or expenses
and changes levels such as stability, or figures such as GDP and unemployment. Such icons are called facilities. When
the Crisis Staff selects an icon, the icon panel shows an "Effect on a country" section. For an icon whose glyph is
recognised (a mine, a refinery, a port, a field hospital and so on) the section opens with a suggestion: the kind comes
from the glyph, the country from where the icon stands, and "Make it a facility" sets the kind, the country and the
kind's ready effect in one click. Another kind or country is chosen under "Different kind or country". A facility can
also be placed from the "Facilities and effects" part of the Economy and treasury page under "All data": choose the kind,
press "Place on the map" and click the map (that card's country is linked).

Every kind has a ready effect: a public institution gives overall stability +1, a mine gives mining +1, an unrest
hotspot gives stability -1 and government control -1, and so on. Bank, trade centre and "Other" have no ready effect. In
the effect editor "+ Add an effect" adds up to eight effects: a step from -3 to +3 on a level, an amount on a number.
"Use the ready effect" goes back to the kind's list. The chips at the top of the section show the effects, and the "In
the country status now" line shows what changes on the card. Income, expenses and the note are in the "Figures" part;
a new facility starts with the "Medium" amount worked out from the country's GDP (or else its base income). The "None /
Small / Medium / Large" buttons under the kind change it with one press; if the country status has no GDP the amount is 0
and the buttons do not show. Unrest, smuggling, pollution and a blockade earn nothing. When the kind changes a ready size
moves to the new kind, and an amount entered by hand is left alone. "Remove the facility" in the "..." menu leaves the icon on the map and removes only its effect on the
country.

A facility has a single status, picked from the icon's status chips at the top. A working facility gives its full
effect. A damaged facility gives half its income and effects and keeps its full expenses; half a step does not change a
level ("+0.5" is shown). A destroyed or planned facility has no income, expenses or effect, and deleting the icon
removes the effect too. The "Closed" switch in the section stops the facility by the Crisis Staff's decision: no income,
expenses or effect. On a damaged or destroyed facility the "Repair" button sets the icon to Active and also clears
facility damage left from an old save; it leaves the Closed setting alone. When the owner changes, a layer is deleted,
Ctrl+Z is used or a save point is restored, the effect comes out right by itself.

The value the Crisis Staff writes on the card stays as the base and is never overwritten; the value shown is the
effective value, the base plus the effects. The Stability dial shows "base Moderate, +1" under "High", and a level row
shows "now High (+1)". If the base is empty or text, no effect is applied and the row says "No base set, N effects
waiting".

Who sees what: the Crisis Staff sees the base, the effective value and every icon's effect. The country's delegation
sees the card's effective values and the figures and effects of its own country's icons; the effect of icons it cannot
see is given as a single total, without names or places. Other delegates, observers and the presentation screen see only
the effective value; neither the base nor the breakdown is sent. Nothing of a secret section is sent, neither its values
nor its effects. Everyone who sees an icon sees its kind, its linked country and its status. A delegate cannot change
the status of an icon that affects a country, move it or delete it.

On the map a small badge sits at the top left of an icon with an effect: a coin shows the direction of money and a
column the direction of stability with arrows, and other level effects are a single dot. A damaged facility's badge has
a dashed frame; a destroyed, planned or closed one is struck through. The tooltip says it in words: "Botswana · +2.6M
Rand a month · Overall stability +1 · Damaged: half". The Crisis Staff sees the badges, and so does a country's
delegation on its own country's icons; rival delegates see only the occupation and blockade marks, the presentation
screen and "View as" see none. Whoever sees badges with figures also gets an "Effect lens" button at the top right of the
map: while it is on, everything without an effect fades. It only changes the view. When changing or deleting an icon changes a country's effective level or monthly net,
the Crisis Staff and that country's delegation get a short notification: "Gaborone University was damaged: Botswana
stability High → Moderate". Several changes are gathered in one notification.
The delegation also reads its war fatigue, a population that changed with territory, and sanctions or agreements that touch its country.

Monthly income and expenses: the monthly net of the facilities is added to the base income (taxes etc.) and base
expenses (salaries etc.) on the Economy and treasury page and shown on the Treasury dial as "a month". Foreign debt
interest joins the sum when there are debt items, and tariffs and domestic debt interest when the linked economy is on.
The base income and expenses boxes show today's amount, and what you type is today's amount too; it then grows with prices.
Facility figures are written in the currency of the country that owns the facility. When the country a facility is linked to has been deleted,
its panel says "no owner" and its new country is picked from the list; the window that deletes a country says how many facilities lose their owner.

The treasury is processed with the game date by itself. A new card starts on the current game date. When the date moves
on (the date chip, its "+1 day", "+1 week" and "+1 month" buttons, or "Advance the date…"), every card's days in between
are counted, each day being the monthly amount divided by the number of days in that calendar month; the amount is added
to the treasury and a row is written to the "Treasury movements" table. The same days are never processed twice. Ctrl+Z
undoes the date and the treasuries together; if the date goes back, the treasury is left alone. So a facility destroyed
later does not take back the income of the days before. If the gap is longer than 3660 days or the treasury limit would
be exceeded, that card is skipped and a short warning names the countries. "Process income and expenses now" stays in
the "..." menu of the status screen as a fallback for processing by hand. A card from an old save that has not started
yet starts by itself the first time the date moves on; "Start from today" starts it without waiting. In the "Add to /
take from the treasury…" window the amount is written as a positive number, then you choose "Add" or "Take". If the
treasury was written as text rather than a number (for example "12 Million Rand / month"), the first processing or
manual movement starts from 0 and replaces the text with a number; Ctrl+Z brings the text back.

A jump of more than a year asks first and says how many countries will be processed for how many years. When the date is
moved behind the day the countries were processed up to, two ways are offered: "Undo the last advance" (if your last move
was a date advance; the treasuries and values go back too) and "Continue from here as they are" (the treasuries stay and
the economy goes on from the new date). If you miss the window, the country status keeps a line saying the economy is
standing still, with the same button.

A country hidden on the map (merged or hidden by hand) is not in the World list and is not processed when the date moves
on. Its country status is not deleted: when the country comes back to the map it goes on from the date of that day, and
the months in between are not processed.

The country status changes hands with the territory. Every province has a fixed share of population and GDP; a country is the
sum of the places it holds. However the published border changes (transferring provinces or territory, splitting, merging,
bringing back, editing the border by hand, drawing or deleting a country, resetting changes), the share is applied on its own;
a difference under 0.05% does not count. If an ongoing event is cutting the income of the giving country, the receiver gets the reduced income
too, so the total does not swell. When the event ends, both countries go back to their income without it. If one of the countries is taken off the map while the draft is waiting, the share still applies, and so
does the rate the Crisis Staff chose; the result is the same as publishing first and removing it afterwards. When the territory is given back both countries return to their old values: even if
exchange rates, war or manual entries changed the cards in between, as much leaves as came. The share of land that belongs to
nobody, or goes to a country without a status, leaves the status of the country and comes back with the land. Land that comes from a country without a
status brings the population and GDP it has in the official data of that country. Borders and countries only the Crisis Staff can
see do not count.

In the Transfer territory, Transfer provinces and Split windows the "Share the country status too" box starts ticked. The
window says "Turkey: 1.4% of the population, 1.5% of the GDP, 1 facility → Syria" and shows the population, GDP, treasury and
debt that go over; a single slider changes it, and with the box off the country statuses do not move. After a border edited by
hand the message says how much went over; "Keep the economy" leaves the new border and puts the country statuses back.
Population and head counts, GDP, treasury,
debt, foreign trade, base income and expenses are shared, and the facilities in the area go over. Rates and levels stay
where they are; in the linked economy a transfer is not a shock by itself. If the currencies differ, the amounts are
converted at the exchange rate; without a rate the money is not shared and the window says so. After a split the new country
is born with its share and with the levels, rates and currency of the old one. With "Shake the
public" ticked the giving country goes through political turmoil in proportion to the loss (it halves in 6 months); it
starts ticked when the two sides are hostile or the country is tired of war. For a country delegates can see, the status
changes in the same publication as the border: nobody can read anything before it, and a discarded draft leaves no trace.
One Ctrl+Z brings everything back. If someone else changed the shared numbers of one of the two countries in the meantime, the undo
stops as a whole and says why: going back halfway would count people and money twice.

**A new country.** A country born on the map is like any other. Whether it was split off, made from provinces or drawn by hand, the moment
it is published it comes with its people, GDP, budget, currency, neighbours and relations; the values are worked out from the share of its
land, and if it took land from several countries their shares are added up. If the country the land comes from has no status, the share is taken
from its official data. If a party carries its name, that party plays it. The fastest way is Borders › "Set up a new country": pick the
provinces and type the name. It uses the country panel and stands in the "Countries" group of the left list; a right-click on it opens the
country menu. A country cannot be duplicated; a pasted copy is a plain area. When you delete it, the confirmation asks what happens to its land: by
default the land goes back, with its people and economy, to the country it came from; with "Leave it unclaimed" its value waits until the land is
claimed again. The same question comes up for a multiple selection, for Ctrl+X and when a layer is deleted: one window, one action and one Ctrl+Z
however many countries there are. If the country the land came from was merged into another one, the land goes to the country that holds the rest of
it. A country cut with Ctrl+X goes back to its place as a country with Ctrl+V; its economy is worked out again from its land, its cabinet and notes
do not come (use Ctrl+Z for those). A province with no owner set by hand belongs to whoever holds most of it. Where there is no official data (Taiwan, for
example) the country starts with the set-up screen.

In an old committee the territory may have changed while the country status did not. Nothing is recalculated when it opens; the
country window shows the line "Official population of its land on the map 47m, on the card 60m". "Recalculate from the map" shows
both figures and asks for confirmation: population and GDP move to the official values, treasury, debt and trade change in
proportion to the GDP, rates and levels stay.

Occupation and blockade are worked out on their own. When an enemy land unit within 15 km of a facility of a country with
the linked economy is stronger than the friendly units there, the facility becomes "Occupied": income and effects stop,
expenses go on. When enemy ships within 100 km of a port are stronger than the friendly ships, the port becomes
"Blockaded": income falls to a quarter and the port access of the country drops for the time being. It ends on its own
when the unit leaves. In a ceasefire the armies stay where they are, so an occupation goes on while a blockade is lifted; peace ends both. The badge on the map carries a small flag or a no-entry mark (the legend explains them), the facility panel says why and what it
does to the income, and the country window says how many facilities are occupied. The "Nearby units affect it" tick in the
facility panel switches this off for a single facility. A unit the delegation of the country cannot see is not counted;
the Crisis Staff gets the suggestion "A hidden unit holds this place" and counts it with one press of "Count as occupied".
A viewer who cannot see the unit sees the facility as before. A blockade icon linked to a country lowers its port access
by two steps.

**Occupied provinces.** A province is occupied when the enemy land force inside it is stronger than the force of the country and its allies
there. The province is hatched on the map and gets a flag. The border does not change and nothing is written on the country's card. The
country cannot collect the taxes of that province; the holder gets half of them, and at most half of its own tax income in total. If the
economy of the owner is secret, that share is worked out from the official GDP of the province, so the holder cannot read the hidden income.
When a militia without a country holds it, nobody gets the taxes. It ends when the unit leaves. The monthly breakdown has the lines "3
occupied provinces" and "3 provinces held", and the country window lists them; press one to go there on the map. Each delegation sees only the
occupation worked out from the units it can see: it cannot read a hidden unit from its map or from its money. The province panel says who
holds it and how much cannot be collected a month. "Transfer to Syria" opens the transfer window with the receiver ready; no land moves
until you confirm. When nobody really holds the province but a delegation believes so because it cannot see the other side's unit, the Crisis
Staff reads "The province is not occupied" with who is mistaken and what it cannot see, and no transfer is suggested. The rule works for countries whose new calculations are open (in an old committee, after the date first moves on) and
needs a Hostile or Ceasefire relation between the parties (peace ends the occupation). When an occupation begins and when it ends, the Crisis Staff and the delegations of both countries
get a single notice: which province, whose, and who holds it. A delegate reads the name of the holder only when it sees a unit in the colour of a
party that stands in the legend.

War damages facilities too. The target of a stand-off strike can be a facility without units (a direct hit). In battle
and strike reports, facilities within 2 km of the icons under fire get full collateral damage points, fading out towards
8 km; a facility never takes part in a battle as a side. The "Facility damage" block in the report window shows each
facility's points and outcome. When the result is applied, 30 points make a facility damaged, and 100 points, or 60 on
an already damaged one, destroy it; planned, unverified or moved icons are not touched. Ctrl+Z undoes it together with
the result. "War damage to facilities" in the War tab's balance settings scales this damage: 1 is the default, 2 doubles
it, 0 turns it off. With "Realistic war" on (the value in a new committee) a nearby facility takes at most half the damage the
same fire would do as a direct strike, so at most 50 points: it is damaged but not destroyed. To destroy a facility, pick it as the target.

Importing from Excel: "Import from Excel…" in the "..." menu of the status screen (below the setup steps while there is
no card) reads the committee's own country file (.xlsx) or a table copied from Excel or Google Sheets. The Politics
(fields, foreign relations, regions), Ministries (cabinet), Parties (political parties), Military (the
"Personnel Status" block: security institutions) and Status (events) sheets are recognised; Roll Call sheets and the
unit block of the Military sheet are not imported. Labels may be in English or Turkish; an unrecognised row goes to
"The committee's own rows". A preview comes first: which fields are taken, what is taken as text, and the warnings. For
fields that already have a value choose "Overwrite existing values" or "Only fill empty fields"; with the second, list
rows are added to the end and a row already on the card is not added twice. A value that cannot be read as a number does not
replace a number on the card; the preview says that the value in the country status stays. "Import into the country status" writes
everything in a single action and Ctrl+Z undoes it. Treasury movements, the delegation, secret sections and the note do
not change on import, and imported values leave no trend arrow. A file that is too large or damaged is refused with a
reason in both languages.

Percentage fields look at the format of the cell. In a cell with a percent format in Excel, 0.8 is taken as 80%. A plain
0.8 typed into a cell without a percent format stays 0.8% and the preview notes "No percent format"; for 80%, type 80 or
80% in the cell. In a copied table, "80%" and "%80" are read as 80. Amounts such as "300 Mr", "2.5 Mn", "$12.5 billion",
"12.5 bn $", "1.25E+12" and a negative in brackets, "(250,000)", are recognised. A lone "B" is not read: it means thousand in
Turkish and billion in English.

The currency in the file is recognised from the list: "Rand", "ZAR" or "R" becomes the South African rand; a name that
fits several currencies or none stays as written. An amount in another currency is converted to the card's currency when
both rates are known, and the preview notes "The amount was converted to the sheet currency at the exchange rate";
otherwise it is taken as text. If the file has a rate row such as "1 ZAR = 0.054 USD", the preview shows an
"Apply to the rates" button; no rate changes until you press it. Debt items are not imported from Excel, only the total
debt. A number outside the limits of its field (500 working hours a day, more unemployed than the labour force) is not
taken, and the preview says so. While the linked economy is on, imported values are not a shock: they show exactly as in the file and become the
new balance.

### Currency, exchange rates, debt and the linked economy

Only the Crisis Staff makes the changes in this section, and Ctrl+Z undoes them. Delegates see the results. All figures
here are fictional examples.

#### Currency

A country's currency is picked from a list: during setup, or with the "Currency" button on the Economy and treasury page
under "All data". The list has 155 currencies (national and regional currencies in circulation, plus XDR for IMF loans).
Search by code, name, symbol or country; the country's own currency is at the top under "Suggested". For a fictional
country, "+ Create a fictional currency" asks for a name, a symbol, a three-letter code and a rate.

When a currency is chosen in the committee for the first time, or the first debt is entered in it, its official starting
rate is written by itself. Source: U.S. Treasury Reporting Rates of Exchange, 30 September 2026. The rates of 144
currencies (the dollar included) come from this source. Five (PAB, BTN, FKP, GIP, SHP) use their official 1:1 peg to
another currency. The remaining six (AWG, KPW, MOP, VED, XDR, XPF) have no starting rate; the screen says "no rate" and
the Crisis Staff sets one. The program never guesses a rate and never fetches rates from the internet.

In older committees a name typed by hand ("Rand") stays as it is. Exchange rates and foreign debt are off for that
country until you press the "pick from the list: ZAR?" chip. If the currency is already a code ("ZAR") but has no rate,
its row on the rate board has an "Official starting rate" button; one click is enough.

#### Exchange rates

The rate board is the "Exchange rates" tab of the World section in the Updates tab. Each row shows a currency, its rate
("1 $ = 40 ₺"), the last change, and how many countries and debt items use it. Delegates and observers read only the
currencies used by a country or debt they can see, and those the Crisis Staff added by hand that nothing secret uses. The
currency of a hidden country or a secret debt is not sent to them; when the country or the debt is opened, the row comes with
it. When the Crisis Staff opens a row, it finds two separate actions:

| Action | What it does | When to use it |
|---|---|---|
| **Set the rate** (quiet) | The new rate is simply accepted and the economy is not shaken | While building the scenario, or to correct a wrong rate |
| **Currency shock** (shakes the economy) | The currency suddenly loses or gains value; inflation, exports and imports react and the effect halves in 6 months | When a crisis breaks out in play |

Both actions recalculate the burden of foreign debt at the new rate. The effect of a shock on inflation and trade shows
only in countries with the linked economy on. Shock chips go from -20% to +20%, and "Custom" takes another percentage;
hovering over a chip tells the result in advance ("-20%: becomes 1 $ = 50 ₺; Turkey external debt +25%"). The "Interest,
tariffs, wages and exchange rate" section of the status screen has the same chips. "New balance" in the row clears what is left of a shock.

- "Pair setting" writes the rate between two currencies directly: "1 EUR = 55 TRY". The left currency moves, or the
  right one if the left is the dollar. This is quiet too.
- "Converter" is open to everyone and changes nothing: choose an amount and two currencies and read the result.
- "+ Add a currency" puts a currency on the board that nobody uses yet.

Rates move in two ways: by a decision of the Crisis Staff, and by themselves as the date moves on. At the start of
each month a currency loses or gains value by the gap between the inflation of the linked countries that use it and the
inflation of the dollar. If several countries use it, the one with the larger GDP weighs more. The inflation of the dollar
counts as 2% a year, or is read from the USA if its linked economy is on. The currency of a country whose real interest falls, whose
stability drops or that cannot pay its debt loses value a little faster; shared currencies such as the euro are not affected by that.
This drift is not a shock: the row says "last month, by itself", and an open row explains it. The dollar and a currency without a linked country stay where they
are. The Crisis Staff can always change a rate by hand.

A change of more than 5% sends everyone a short notification. The delegation of a country with debt in that currency, and
the Crisis Staff, also read how much the debt burden changed. When several currencies drift at the start of a month they are in one
sentence, and a delegate's own currency comes first.

#### Foreign debt

In the Debt section of the status screen every debt is a separate item in its own currency: a debt of 100,000 dollars
stays 100,000 dollars whatever the rate. Its value in the country's currency, its monthly interest and the debt to GDP
ratio change with the rate at once. Say Turkey owes 100,000 dollars at 6% a year:

| | 1 $ = 40 ₺ | 1 $ = 50 ₺ (-20% shock) |
|---|---|---|
| Value of the debt | ₺4,000,000 | ₺5,000,000 |
| Monthly interest | ₺20,000 | ₺25,000 |

- "+ Take a new loan": currency, amount, interest, due date and creditor are picked from chips, without typing.
  "Take the loan" adds the amount to the treasury at the current rate.
- The creditor can be an institution or a country whose status is set up. With a country, the money leaves its treasury, and interest,
  repayments and the principal at maturity go into it. Both treasuries move in the same step and Ctrl+Z restores both. The Debt
  section of the lender shows "Money lent". Changing the creditor of an existing item does not touch the treasuries.
  When borrower and lender merge, the debt between them is closed. If the lending country is deleted and its land goes back, its claim passes to the country that gets most of the land (a debt of that country itself is closed); if the land stays without an owner, the debt goes on without a creditor.
- "+ Record an existing debt" is for a debt that is already there when the scenario starts. It leaves the treasury alone
  and counts in the debt total and the interest. It is part of the usual debt of the country and does not lower stability.
- "Repay": 10%, 25%, "All" or an amount you set leaves the treasury at the current rate. If the treasury is not enough
  you are warned, not stopped.
- "Delete record" removes an item entered by mistake. The treasury and its ledger do not change.

The summary line of the section gives the monthly interest, the principal due this year and the debt renewed this year
separately. The principal due is what the items owe this year, and it leaves the treasury on its day. The yearly share of
debt not split into items is renewed: it does not leave the treasury and the debt stays the same.

When the treasury runs out, the monthly shortfall goes into the domestic debt; an empty treasury alone does not lower stability. The burden of the debt does: the part
of the debt to GDP ratio above what is usual for the country. The usual ratio is the opening debt plus the debt the opening deficit will build up, and it moves with prices
and the economy. Past 15 points stability drops one step, past 40 two; the share of interest in income counts as well. Past 60 points, or when interest takes more than
half of income, nobody lends: the shortfall comes out of the treasury, the treasury goes negative and in the end the country cannot pay its debt. The Debt section shows it
in the line "Extra debt burden". A treasury pushed below zero by hand or by a payment becomes domestic debt at the start of each month, at most one month of income a
month, as long as somebody lends. In a committee opened in the previous version, the debt at the first start of a month counts as usual; no number jumps that day.

Where GDP is not entered, the burden is measured against income, with the same limits. Exports and imports follow prices and growth there too. Yearly income is taken as a quarter of GDP; if the GDP was deleted later, its share
on that day is used and the burden does not change that day. In such a country, changing income by hand does not move the army cost, the foreign support or the burden. If income is empty too, monthly spending is used. If both are empty the burden cannot be measured: the treasury
goes negative and no debt is added. The screen never shows an estimated GDP; it says what the burden was measured against. If such a country merges with one whose GDP is
known, or gives land to it, its part is worked out from its income and the total GDP is marked "game estimate". If both income and spending are empty nothing is worked out and the window says so.

The debt limit grows with the economy at the start of every month. Its ratio to GDP stays the same, so high inflation does not wear it away.

A negative treasury is debt too. It counts in the total debt and, while the linked economy is on, pays the country's
interest. Beyond six months of income the warning "Cannot pay its debt" appears, five points are added to the interest (and
it never stays below inflation), and stability and services fall by one more level.

The consequences start at the beginning of the next month. Interest on foreign debt is not paid and is added to the item; principal that
falls due is put off for a year. Nothing reaches the treasury of the lender, whose screen says "not being paid" next to the item. The
currency of the country loses value, prices rise, growth falls by 1.5 points and stability can fall one step further. The negative
treasury does not grow beyond 24 months of income: anything above that is unpaid spending and lowers public services. Once the negative
treasury is below four months of income, the country pays again.

The Crisis Staff can end this with "Restructure the debt" in the Debt section: the interest on foreign items is halved and their due
dates move five years on, the negative treasury becomes domestic debt at half the interest, and the treasury starts from zero. It is one
step and Ctrl+Z undoes it. Delegates read the warning but do not see the button.

Interest, due date, creditor and note can be changed later; the currency and the amount cannot, and the amount only goes
down by repaying. An item in a currency without a rate stays out of the total and is marked "no rate".
"Debt not split into items" is the older total debt in the country's own currency; there is no need to turn it into
items.

#### Money between countries

"Give money to another country…" in the country window asks for the two countries, the type (grant or loan), the currency and the amount; a loan also has interest and a due
date. The money leaves the treasury of the giver and enters that of the receiver at the rate of that day; the window shows both treasuries before and after. A loan is
recorded with its lender. If the treasury of the giver is empty the money goes into its domestic debt, and if it is not enough the treasury goes negative; the window says
which. The empty treasury of a receiver opens with the amount. It is one step: Ctrl+Z undoes both countries together, and if the other desk has moved one of the treasuries
since, only this payment is undone. The delegation of each country reads the line in its own treasury movements; a state it cannot see appears as "Hidden state".

#### Linked economy

While the linked economy is on, values affect each other. Raise the interest rate: inflation falls, growth slows,
unemployment rises. Tariffs bring income but raise prices and cut imports and exports; stability and corruption act on growth, growth on
unemployment, GDP on tax income. The other fields are linked too:

| When this changes | These move |
|---|---|
| Minimum wage | Average wage, inflation, unemployment, working conditions |
| Transport, rail, energy, communications | Growth; energy also moves inflation and exports |
| Agriculture, mining, manufacturing, ports, foreign relations | Exports, and through them growth and unemployment; agriculture also moves inflation and famine risk, manufacturing also moves growth |
| Destruction: the total loss in infrastructure and production levels | GDP shrinks the same day (1.5% per step, 40% at most) and unemployment rises; it comes back with the levels |
| A new or lost facility | GDP and employment; when the net income of facilities passes 15% of GDP, the part above it counts half |
| Exports | Growth, unemployment, tax income |
| Imports | When they fall, growth and tax income fall, prices rise and the famine risk grows |
| Base spending | Cutting it relieves the treasury; social services, education and growth fall |
| Policy interest rate | Inflation and growth at once; interest on domestic debt slowly, about a quarter of the gap a year. Cutting it pushes prices up harder than raising it pulls them down, and the boost to growth fades in about 15 months. A low interest rate, low taxes and spending together add at most 1.5 points to growth |
| Tariffs | Income, prices, imports and exports; every point added cuts exports by 0.6%. Above 40% they cut imports twice as hard too and income stops rising |
| The treasury and the debt burden | Stability and social services: debt above the usual level lowers them one step past 15 points of GDP, two past 40. Once nobody lends, a treasury below zero lowers them too |
| The debt to GDP ratio | When it passes its starting level by more than 25 points, investor confidence falls and new debt is dearer; twice as much if the debt limit is exceeded too |
| Inflation | Growth, wages, level rules; the exchange rate at the start of each month. Below zero (deflation) it lowers growth. Above 10%, a better treasury or debt burden does not raise stability |
| Water distribution | Clean water and famine risk, and through them nutrition, epidemic risk and infant mortality |
| Judiciary, border security, government control | Corruption, trafficking, forced labour, tax income |
| Education, child labour | Literacy (slowly, 0.3 points a month), and through it growth |
| Doctors, hospitals, quarantine, housing | Epidemic risk, infant mortality, life expectancy; housing also moves fire risk |
| A sudden change in population (migration, losses) | GDP, labour force and tax income in the same direction; public spending follows more slowly |
| Age structure, dependents | Public spending, labour force |
| Regional stability, trafficking, famine, working conditions | Overall stability, and through it investment and growth |
| War fatigue (military and civilian losses) | Growth and investor confidence fall, prices rise a little; stability after heavy losses. It halves in 180 days of peace |
| Political turmoil (lost land, an election, a fallen government, a coup attempt) | Growth, investor confidence, stability; fades at the same pace. A coup attempt lowers government control too |
| A larger army | An "Army" cost in the monthly net, labour force, growth. An army brings its cost whichever comes first, the army or the country ("The cost of a unit"); in an older committee the country stays as it was until the date first moves on, and the army on the map that day counts as already in the budget |
| Port access | Imports as well as exports; a blockaded port lowers it |
| Taxes | Income on one side; growth, investor confidence and stability on the other. The lever does nothing until the monthly income is entered, nor does the spending lever until the monthly spending is |
| Public spending | Expenses and inflation; social services, education and growth |
| Epidemic risk | Growth falls when it rises; health, population and spending already follow |
| Support for the government (the share of the parties in it) | Stability, government control and investor confidence |
| Sanctions, trade agreements | Exports and imports, in proportion to the size of the other economy; losing more than 30% of trade can shake stability too |
| The collapse of other countries | Exports: the collapse of a large economy hits everyone, that of a neighbour or trade partner more. A country with a secret economy is not counted |
| Famine or epidemic risk at the highest level | Population: lives are lost at the start of each month |
| Money lent to another country | Interest, and the principal at maturity, go to the lender's treasury |
| A neighbour that collapsed or is worn out by war | Refugees arrive: population, public spending and pressure on social services. At first they have no jobs; as they settle in they work and produce |
| Ready-made event (oil shock, food crisis, epidemic, recession, strike, closed trade route, disaster, boom year) | Prices, growth, trade, income and the levels concerned; the effect is not written to the card and fades with time. Oil buyers lose, sellers gain |

One very large shock shakes a balanced country too: a currency that loses more than 30% of its value, energy falling by three steps or
the epidemic risk reaching "Very high" lowers stability by one step.

The share of war, armies and ties between countries is scaled by "Effect of war on countries" in the balance settings: Off, Low
(half), Standard, High (double). Lending between countries does not depend on it: the money always moves in both treasuries. In an older committee these links start with the first date step; until then no number moves.
There the share of destruction, unpaid debt, the debt ratio and the world economy counts from the first start of a month; destruction and debt from before that day are taken as the starting point.

Occupied facilities and provinces and blockaded ports count too (the rules are under "Country status and economic facilities").
The parties must be Hostile and the party must belong to a country.

One small change does not send a country over a cliff: it moves what is close to it and fades out there. Only the
cabinet, party ideology, event lines and the old text fields move nothing; the screen says they are "for information only". The value the Crisis Staff writes counts as the balance and is never erased; the screen
shows the result on top of it. That is why no value moves at the moment you switch it on, except where a currency shock is
still fading.

- It starts on in a newly set up country. In countries from older committees it is off, and nothing changes until you
  press "Switch on". Next to that button you read how the monthly net will change, because domestic debt interest and the cost of
  the army are then included.
- Filling an empty field for the first time is not a shock: the value you enter counts as the balance from that moment.
  The same goes for adding or removing a row in regional stability or the security institutions, or a foreign relation with a free
  name. A relation with a country on the map is neutral while it has no row: giving it a score other than 5 is a change, and its
  effect is divided over all countries that have a status.
  Effects start when you change a value that is already there.
- "New balance" (under "More actions"): the values on the screen become the new starting point, and effects are measured from there. The monthly
  net stays the same.
- "Switch off the linked economy" (under "More actions", asks first): link effects leave the screen, and rates and levels go back to the values the Crisis Staff wrote. Elapsed time is
  not undone: GDP and population stay where they are, and income, spending, wages and trade stay at today's prices.

#### Politics: parties, elections, cabinet

At the top of the Politics page under "All data" you see the support for the government: the total of the parties in it, and a bar.
One slider sets the support of a party, and "In government" puts the party in the government. When support moves by 30 points,
government control moves by one step and stability is affected too; a fall of 45 points lowers stability by two steps. Investor
confidence follows support point by point. In a country with no support figures this link does not run.

- "Election…": you set the votes and the new government. "Government fell…": you choose who is in the new government. Each is a single
  step: it changes the government, writes a line under Events and starts political turmoil (20 points for an election, 45 when the
  government falls). Turmoil lowers growth and investor confidence and halves in 180 days. Ctrl+Z undoes all three together.
- The cabinet is shown seat by seat. A ready-made office button ("Defence Minister") adds a seat; a seat without a name shows as
  "Vacant seat". The ready-made offices read in both languages.
- A foreign relations score is written for both countries: when Syria is 3 in Turkey, Turkey becomes 3 in the list of Syria. Both
  countries need a status. The score of a country whose "Foreign relations" section is secret is not written to a country whose
  section is open. The list shows only the relations you wrote; the rest are in the line "Neutral with 12 countries (5/10)": open it and
  move a slider to make a tile. Deleting a tile makes the relation neutral again.

#### Sanctions, trade agreements and refugees

Under each tile of the World list, and in the country status window, there are "Impose sanctions" and "Trade agreement" buttons. You
choose the other country and, for sanctions, the direction ("imposes", "is the target", "mutual"); how much the foreign trade of both
countries will move is written before you confirm. Sanctions cut the target's exports and imports in proportion to the size of the
country that imposes them (25% at most from one country, 60% from all), and that country loses a little too. An agreement raises the
trade of both sides by up to 15%. Sanctions and an agreement do not stand together between the same two countries: the new one
removes the old one. When a country that imposes or is under sanctions is merged into another one and leaves the map, the sanctions go on with the
country that remains; when it is brought back, everything returns to how it was. While sanctions last, the target finds new markets: a third of the exports it lost comes back in about two years.

When the parties of two countries become Hostile, the Crisis Staff gets one suggestion to "Cut trade". If you press "No", you are not
asked again for that pair.

At the start of each month refugees leave a country whose stability has fallen to "Inadequate" or "None" or that is worn out by war, and go
to its neighbours (0.1% or 0.3% of the population; it slows down and halves in two years). A country that started at that level loses no one.
A neighbour takes in at most 0.5% of its population a month; the rest go abroad. When the date moves on the Crisis Staff sees a short summary, and the status screen of the host country says how many people it hosts.

#### Ready-made events

The World section of the Updates tab and the country status window have a "Start an event" button that only the Crisis Staff sees. In the
window you make three choices without typing anything:

1. The event: oil shock, food crisis, epidemic, global recession, major strike, trade route closed, natural disaster, coup attempt,
   currency crisis, refugee wave, foreign aid or boom year.
2. The weight: Light, Medium, Severe.
3. The countries: one or several. An oil shock, food crisis, epidemic or boom year can also start for "The whole world". A global
   recession always affects the whole world.

"What will happen?" shows with arrows where inflation, growth, stability and the monthly net will go in the six most affected countries,
and the treasury, exchange rate and population where they change; stability is the level it will reach within the next two months. "Start" is a single step and Ctrl+Z undoes all of it. Only countries
with the linked economy switched on are affected (except by foreign aid, the relief cost of a disaster, a currency crisis and a refugee wave); if your choice would
affect no country, the window says why.

An ongoing event stays in the World section as a card: its name, weight, place and a bar for the effect that is left. The effect fades as
the game date moves on and a finished event leaves the list by itself; "End" ends it at once. A currency crisis started again within six months has half the
effect, and the preview says so. Currency crises together take at most four fifths of the real value of a currency; setting the rate by hand restarts that limit. Foreign aid, a currency crisis, a refugee
wave and a coup attempt are applied once and do not stay in the list. Without a game date an event lasts until you end it.

"Write a bulletin" in the notice that appears after the start puts a short news text in the bulletin box. It is not sent by itself: you
edit it, choose who can see it and send it.

#### Why?

Every value that is affected has a "?" button next to it. The "Why?" window explains the number line by line: the Crisis
Staff baseline, facility effects, the share of the exchange rate, interest or tariffs, and the shown value at the
bottom. The lines add up to that value. Below them you read what the value is affected by and what it affects. The
Crisis Staff can freeze a value here with "Pin"; the linked economy then no longer acts on it.

#### When the date moves on

- In every country the monthly net goes into the treasury. Interest on debt items is paid too, and a debt that falls due
  is repaid from the treasury in one go.
- With the linked economy on, GDP moves with growth and inflation and the population with its growth rate; as prices and
  the population rise, public spending grows. Wages follow the usual inflation by themselves but catch up with
  unexpected inflation only later, and purchasing power falls in between.
- At the start of each month sixteen levels can move by at most one step. Stability, social services and education look
  at the treasury, inflation and unemployment; corruption and trafficking at the judiciary and border security; epidemic,
  famine, malnutrition, housing and fire risk at water, agriculture and health care. For most of them one small setback
  is not enough: a level moves when two causes add up. When things improve, the levels come back. The total shift never
  exceeds two steps (only stability can fall one step further in a country that cannot pay its debt and one more where war fatigue is at
  its highest), and "Why?" names the target in advance ("Target Low: it moves down one step at the start of the
  month.").
- What is left of a currency shock fades; the rate itself drifts at the start of each month. In a long
  jump too, the interest and due dates of each month are processed at the rate of that month.
- For a debt item in a currency without a rate, interest and due date are not processed; a short warning names the
  country.

The result comes as a short notification (change in the treasury, external interest, levels that changed, GDP) and stays
on the status screen under "Last date step". While an economy shrinks, GDP that grows only through prices is not given; it
says "economy shrinking" instead. Ctrl+Z undoes the date, treasuries, debts, rates and levels together (what another Crisis Staff tab wrote to a country
meanwhile stays; if a country cannot go back, the date does not go back either and the reason is written), and delegates are
told "The game date was moved back". If the date
goes back, none of them change.

#### Who sees what in the economy

| | Crisis Staff | The country's delegation | Other delegates and observers |
|---|---|---|---|
| Rate board and converter | changes | reads | reads (except currencies used only in secret) |
| Values on the screen | changes | reads | reads (except secret sections) |
| Debt items | changes | reads | reads unless the economy is secret |
| Total debt, monthly interest, this year's principal | sees | reads the same number | reads them unless the economy or the treasury movements are secret; debt and interest are approximate ("~") |
| Monthly net breakdown, "Why?", date summary | sees | sees | does not see |
| War fatigue | sees | sees it with its causes | reads the number unless the economy or the treasury movements are secret |
| The army's share in growth and the labour force | sees | sees | does not see (so that a hidden unit cannot be inferred) |
| Sanctions and trade agreements | changes | reads if it sees both countries | reads if they see both countries |
| Agreements and decisions | writes, ends | reads if the desk opened it to them | reads if the desk opened it to them |
| Upcoming tasks, reminders | uses | does not see | does not see |
| Taxes and public spending | changes | reads | reads unless the economy is secret |
| Political turmoil, refugees hosted | sees | sees | does not see |
| List of ongoing events | starts, ends | does not see it; reads its share in the "Why?" breakdown of its own country | does not see |
| Levers, "Switch on", "New balance", "Switch off the linked economy", "Pin" | uses | none | none |

In the delegation's monthly net breakdown the facilities are a single total: if there is one the delegation cannot see,
its share is inside that total, without a name or place. An effect that comes from a secret section is never sent to
other viewers, so the inflation they see can differ a little from the Crisis Staff's. Because the rate board is open to
everyone, the monthly drift of a currency gives an idea of the inflation of a country whose economy is secret.

### Long sessions: saving, backups, picking up again

Committees can run for hours or days; you never need to save by hand.

- **Data folder.** The folder written as `data/` below is `%LOCALAPPDATA%\ZorbyMap\data`; OneDrive does not sync it, so
  saving never waits on a file lock. On macOS it is `~/Library/Application Support/ZorbyMap/data` (or
  `~/.local/share/zorby-map/data` if an earlier version already used it), on Linux `$XDG_DATA_HOME/zorby-map/data` or
  `~/.local/share/zorby-map/data`. The launcher prints its path at start. Older versions kept committees in the `data`
  folder inside the project: at its first start this version copies them to the new place, compares every file by size and
  SHA-256, leaves the old folder untouched as a backup and puts a note in it saying where they went. If the copy does not
  match, that start runs on the old folder and the move is tried again next time. If the new place already has committees,
  nothing is merged.
- **Every change is saved immediately.** Each session is a file under `data/sessions/`. The top bar shows "Saved 14:32".
  Close the site and open it days later: the committee is exactly as you left it, and passwords still work.
- **Pick up where you left off.** The "Pick up where you left off" cards on the start screen list the sessions you joined
  in this browser; usually one click gets you back in.
- **Automatic backups.** Every session with changes is backed up to `data/backups/` every 10 minutes. All backups from the
  last 24 hours and one backup per hour for up to 7 days are kept; the newest 10 always stay, and the last one before a break of over a day stays for 30 days after work resumes. Go back to any of them from "Automatic backups" in the
  **History** tab; the game date, time of day and weather return to that moment too. The current state is saved first.
- **When another program holds the file.** If a backup, a virus scan or OneDrive is holding a committee's file at that
  moment, the file is not treated as damaged and nothing is touched: the server keeps retrying in the background, the
  start screen says why, and the committee comes back by itself once the file can be read.
- **Second backup on this computer**. So that a separate copy remains if the data folder is deleted or damaged,
  the server writes a single zip with all committees to the `Zorby Map Yedekleri` folder in the home folder
  (`~/zorby-map-yedekler` on Linux): at start, at most every 30 minutes while things change, before a committee is archived
  or deleted, and on a clean shutdown. Every backup is read back and verified from start to end after it is written; if
  nothing changed, no new file is written. All of the last 24 hours, one per day for 30 days and one per week for 6 months
  are kept; at most 2 GB in total, at least 5 backups always stay (when the 2 GB are full: the last two and the newest of
  each of the three days before), and if committees disappear all at once the last full backup is protected. The periods
  count the time the app was in use: if the computer's clock jumps, the old backups are not deleted all at once. An
  unreadable file does not stop the backup: it is taken without that file, the Crisis Staff is warned, and it is taken
  again once the file can be read; an incomplete backup never takes the place of a full one. While nothing changes, the last
  backup is read again at start and once a day, and replaced if it was damaged on the disk. If less than 500 MB of disk
  space would remain, nothing is written and the Crisis Staff is warned. The Crisis
  Staff sees the time of the last backup in the "Saved" details; the folder path is shown only to a session opened on the
  server's own computer, and delegates get none of it. A backup holds password hashes but no setup key; the hashes of
  sign-in tokens are removed from the session files and the `.bak`, `-eski-` and `.bozuk-` copies next to them (in a file that
  cannot be parsed, from its text, as far as possible). Do not share the file.
- **Restoring a backup.** If the data folder has no committees, the launcher asks whether to restore the newest backup. By
  hand: close the site and run "Nomos Map Yedekten Geri Yükle" (`.bat`, `.command`, `.sh`) or `node tools/yedek.mjs`
  (`liste` lists, `geri-yukle <file or number>` restores, `simdi` takes one now; `--dry-run` says what would be done and
  writes nothing). A data folder with committees is not overwritten: if you confirm, it is set aside next to it as
  `data-onceki-<time>`; to go back to it, rename the `data` folder while the site is closed and rename the one set aside to
  `data`. If the old `data/` in the project folder has not been moved yet, the tool uses it. `npm test` ignores
  `ZORBY_BACKUP_DIR` and `ZORBY_DATA_DIR` set permanently in the environment. To move to a new computer, copy the backup file into
  the backup folder there and restore it. On a server (Docker, VPS) this backup is off; `tools/yedekle.sh` is used there
  (`docs/YAYIN.md` 7). If a committee's file is damaged and no automatic backup is left, the sign-in screen says so instead of
  "password incorrect"; restore that committee from the second backup.
- **Save points.** "Take a save point" in the History tab stores the current map under a name (e.g. "Save point 3");
  "Return to this save point" goes back to it. Everyone reads one line about it: those connected at that moment, and those who were not, once on their next sign-in. Only Crisis Staff see the save point's name. Country statuses and exchange rates go back with it; an older save point
  that was made before rates were stored leaves the current rates as they are. Each save point is a separate file under
  `data/snapshots/`, so saving does not slow down as they pile up. At most 50 are kept: when the list is full, the oldest
  automatic one ("Before restore") goes first; if none is left, the oldest one you took is deleted and the window names it beforehand. Names given by older versions ("Tur 3 sonu") stay as
  they are.
- **Copying a committee as a template.** In the Crisis Staff account menu, "Download template file (.zorby)…" saves this
  committee's map to a file for a new committee. Layers, items (hidden ones stay hidden), country changes, country
  statuses and exchange rates, the unit catalog, parties (army and relations), balance settings, saved views and
  prepared updates are included. Sign-ins, the log, bulletins, save points, battle reports and items drawn by party
  sign-ins or by deleted sign-ins are not; parties without an army (e.g. press, observers) are not included either.
  Anything visible to "Selected parties" becomes "Crisis Staff only". For unit counts before play, choose the first save
  point as the source. Open the file with "Open from project file" on the sign-in screen: you enter the committee name
  and the Crisis Staff account, and the new committee is created with a new join code. Without the game date,
  exchange rates count as settled at their current value (a running currency shock ends) and debt due dates come empty. With the game date, the first move of the date processes that month too.
- **Chronicle.** "Download chronicle (.html)…" in the File group of the Crisis Staff account menu saves the committee's
  bulletins, agreements, border changes and elections in time order as a single HTML file. "Public content only" holds what
  delegates can see today and can be shared: an agreement that is not public, the border of a hidden country and an election of a
  secret politics section are left out. Undone steps and unpublished drafts are left out of both. Border and election rows appear for
  steps made after this version. "Crisis Staff archive" also holds ready-made events, hidden bulletins, save point names, battle summaries and the casualty tally;
  its file name and first line say so, and it is not for delegates. Images are embedded at a small size with location
  data removed. The file needs no internet, opens in a browser and can be printed.
- **Archive and delete.** "Archive committee" in the account menu moves the committee to `data/archive/`; "Open an archived
  committee" on the start screen brings it back with your Crisis Staff details. "Delete committee" asks you to type the
  committee's name and moves its files to `data/trash/`, where they can still be recovered by hand.
- **Upgrading to this version.** Save points of committees saved by an older version are moved to separate files at the first start;
  each committee's old file is first copied to `data/migration-backup/` and never deleted. After opening your data with this
  version, do not run an older version on the same `data` folder: it cannot restore save points in the new format.
  Browser tabs left open from an older version cannot connect to the updated server (the connection handshake changed):
  ask everyone to reload the page once after an update.
- **Project file.** "Download project file" in the account menu writes the whole session to a single `.zorby` file,
  optionally encrypted with a password (AES-GCM). "Open from project file" on the start screen opens it on another computer;
  usernames and passwords keep working. In a large committee with many save points the file can pass the 40 MB limit: clear
  "Include the save points" in the window. Entries that cannot be read are skipped and their number is written under the new code.

### War simulation

The **War** tab in the left panel is visible to the Crisis Staff only. Delegates never receive the party list, relations, scores or reports.

Parties that have an army are listed under **Parties and relations** by themselves; set the relation between them with a
written button: ally, neutral, ceasefire or hostile. With four or more parties the neutral pairs sit in the "Neutral relations" fold. A party is a power in the game: the units on the map are its army, and
delegates join with its sign-in (username and password). Adding parties and sign-ins is done in the Parties tab ("Add party"
here opens the same window). Name, color, sign-in links and prisoners are under the closed heading at the end of the section.

Then define unit types in the **Unit catalog**. You give the name (T-64, F-16, Leopard) and pick a category. Each category
asks for its own 0-100 scores: health, damage, speed, armor, range, maneuver, stealth, detection and so on. Multiplier and
range can be changed; the combat value is computed from these. Creating a type from scratch ("Start from a category") works
in every category as it always has.

If you like, **Add from the ready catalog** lets you start from a ready-made type. The catalog covers 1950 to 2026, the
Western and Eastern blocs and all 26 categories, about 980 records, and comes with game scores. In the window you filter by
category, bloc, "in service in year", a period range, producer country and name (the search finds the producer country too), and sort by value, name or year. Pressing a
row ticks the record; the small arrow on the right opens a short description and the scores. You add your selection in one go; a record already in the committee is not added
again (unless you choose "Add anyway"). An added type is an ordinary type: you can change its scores, multiplier, range
and name later. A type is named in the interface language active when it is added, and a copy made with Duplicate
carries no catalog link. The catalog holds no real technical data; the scores are game values and their scale is described in
`docs/katalog/STANDART.md`. When you add a unit row to an icon, **Pick from the catalog…** in the list opens the same
window for a single pick, filtered by the icon's category (only tanks on a tank icon; "All categories" brings back the
rest). There, pressing a row selects it and opens the details, and a double click or Enter adds it.

Click an icon, choose its party in the right panel and add unit rows (for example 500 infantry, 50 tanks). An icon counts
as a wide formation, not a single point. A party that can see the icon sees the name, type and count of its units when it clicks on it; scores stay hidden. "Hide
the unit list from delegates" closes the list for that icon.

Use **New battle** in the War tab, or **Start a battle** in the right-click menu of an icon, to pick the two forces, their posture (attacking, defending, dug in) and the number of steps. The
engine works out the result from the scores and real geography: elevation difference, slope, line of sight, distance,
roughness, cities and water. The high side has the advantage, cover reduces infantry losses, and units behind a ridge start
with weak fire and find each other as the steps pass. Targeting depends on the category: MANPADS and air defense hit only air,
ATGMs go for vehicles first, machine guns work against infantry, tanks target everything on the ground. Artillery, missile
ships, aircraft and air defense join within their ranges. If stealth clearly beats detection the aircraft stays unseen; with a
small margin it is seen less and takes less fire.
The "Rough strength" bars in the window have the engine try the current selection a few times: posture, terrain, range, weapon
match-ups, fortification, ammunition, supply, experience and weather count; they refresh when you change something. The bar's tip
says what was counted. Luck is not counted: if the two bars are close, the result can go either way.

The **Move units into contact** box in the battle window comes ticked. While it is ticked, the unfortified ground icons of
a force in the Attack posture advance to firing range of the opposing icons, at most 300 km in one battle. When you apply
the results to the map the icons stay at their new positions. An icon whose straight route is cut by more than 2 km of
water looks for a way around over land; if it finds one it marches along it (the route counts toward the 300 km limit),
otherwise it does not advance. Icons made only of headquarters, logistics or electronic warfare units follow far enough to
keep the advancing friendly icons in their range and stay behind the front. A fortified icon and an icon carrying ships do
not advance; the report says why. Nobody marches on an icon held in reserve. With
the box unticked no icon moves: direct-fire units further than 15 km (contact distance) cannot fire, and the window says
so before you simulate. If an icon that a party can see is about to march on a target that party cannot see, the window
and the report warn you, because the icon's new position gives away where the hidden target is.

**Landing from the sea.** When the way forward crosses the sea, the window shows a "Landing from the sea" box. Tick it and the
unit crosses and comes ashore on the far side. In the first three steps it fires less and loses more. Enemy ships within 60 km of
the crossing raise its losses further, friendly ships lower them. In a report made without the box, "Simulate again with a
landing" does the same.

**Falling back.** For the units of a side that broke, the report shows a "Broken units fall back" box. It comes ticked, and your last choice is
remembered in the committee. When the result is applied, the unit moves at least 10 km away from the opposing icons. With the map zoomed out the distance grows
with the size of the icon, up to 40 km. It does not fall back into the sea or next to another enemy. If there is no room it
stays where it is and the report says so; fortified units and city or facility icons do not move either. The unit also holds its position when an enemy
its delegates cannot see is next to the place it would fall back to: turning another way would give the hidden unit away. "Show on map" draws the
arrows. All of it is part of the same action as applying the result, so one Ctrl+Z undoes it.

You can also strike without starting a battle. Right-click an icon with a howitzer, rocket artillery, a warship or missile
ship, a fighter or a bomber and choose **Ranged strike** (or right-click the target and choose **Strike this target**), then
pick a target in range and the number of salvos. With "Realistic war" on (the value in a new committee) the artillery, rockets and
ships of the target and of its friends within 15 km answer units that fire from land or sea if they are in range (not aircraft, a carrier's air wing or kamikaze drones); a radar that sees the striker
doubles the answer. The window names them in advance under "Counter-fire expected". When it is off, ground units at the target
cannot answer. Aircraft on the ground can be hit. If you send aircraft you pick how they attack: **Stand-off** releases missiles and guided bombs 40 km from the target, with an
effect that depends on the accuracy score (full effect at 100), out of reach of MANPADS and anti-aircraft guns but not long-range SAMs. **Close** gives full accuracy but short-range
air defense fires too. **Radar hunt** fires from further out, going for radars first and then SAMs: lose the radar and the air defense
sees only with its own detection; it is weak against units other than radars and SAMs. Enemy fighters in the area scramble to meet the raid and
bombs are released early; without escort fighters your bombers fly unprotected, and the report says who holds air superiority. Enemy air defense in range opens fire without you selecting it; the window names these units and the target's own air defense before you
simulate and the report says why silent ones held fire.
Fighters on an icon with no ammunition left do not scramble and its MANPADS and anti-aircraft guns do not fire; its SAMs and
radars still see, but the SAMs cannot fire. The window also names any striking icon that has run out of ammunition before you simulate.
Mortars and MANPADS fire only in normal battles.
A city or capital icon without units can be struck too: right-click it and choose **Ranged strike**. The city itself takes no
damage; the report lists only civilian casualties and damage to nearby facilities.

The report shows before, after and losses for each unit row, the factors and the step log. The result has a small element
of chance; "Simulate again" fights the same armies once more. **Apply results to the map** writes the losses into the counts
on the icons. If an icon's position or unit counts changed after the report, applying is refused and you need to simulate
again. For parties whose relation is not hostile (ally, neutral, ceasefire), **Make them hostile** in the window's warning changes the
relation (your selection stays and Ctrl+Z undoes it); to try it without touching the relation, tick "Simulate despite this relation".

**Apply results to the map** saves the result at once, then plays the battle on everyone's map: shells, missiles, explosions,
aircraft. The result stays even if you close the tab. Icons keep their old place and numbers until the animation ends; "Skip" ends it
on your screen only. Ctrl+Z does not have to wait, and undoing stops the animation for everyone. A delegate sees fire only at icons they are allowed to see; the
position of a hidden battery stays hidden and only the falling shell shows. Simulations go to nobody, and "Watch on the map"
plays the animation on your screen alone.

If the winning unit stands in a province of the other party's country, the applied report has a button such as "Transfer Kırşehir to
Syria": the "Transfer provinces" window opens with that province and receiver. The border does not change until you confirm. A winner
without a country gets no button.

A report that has not been applied is marked "Not applied" in the list. If you send its news with "Post to bulletin", the "Apply
results" button in the notification writes the result to the map. Units (opposing or of the same party) that end up on top of each other after a battle
are spread side by side on the screen; their stored places do not change, and they are drawn in place when you zoom in.

**Upkeep in bulk.** A multiple selection, the command panel and an applied report show "Resupply all", "Repair those ready" and
"Return the wounded"; a button with nothing to do is not shown. Each is one action and one Ctrl+Z. The notification says how many
units were affected and how many were skipped and why (supply line cut, still under repair, unit list full).

**War reaches the countries.** The "Effect on countries" section at the top of the report says, before you apply it, what will happen
in each country: the dead, war fatigue, growth, and whether stability will fall at the start of the month. Military losses
come out of the country that pays for the unit (the party's country unless you chose another), civilian losses out of the country the settlement is in on today's map; the wounded and the
captured only add fatigue, and the winner tires less. The crew of a lost tank, aircraft or ship counts as military losses too (4 in a
tank, 1 in a fighter, 200 in a warship; these are game figures), and the lost equipment adds fatigue of its own. Drones and vehicles
that can be repaired cost no lives. "Apply the results to the countries" starts ticked; untick it and only
the map changes. Stand-off strikes and front battles work the same way. Ctrl+Z undoes everything together;
if the date has moved on or another desk has edited the country in the meantime, only the share of the battle is taken back. The
Status screen of the country window shows a "War fatigue" dial that fades in peacetime.

The country of a party is on its card in the Parties tab: "Country: Syria (automatic)". The app finds it from the delegation of the
sign-ins or from the name of the party; "Change" picks another country or "No country". The window for a new party asks for its
country too. Delegates do not see this link.

**The cost of a unit.** Every unit on the map has a monthly cost. Select a unit: "monthly cost" closes the row of figures and below it stands
"Turkey pays (its party's country)". "Change" picks another country or "No country (militia)", and each country shows what the unit would cost it a
month. With several units selected, the summary gives the total monthly cost per country and the same choice is under "Who pays for it?". War losses and reinforcement costs go to the chosen country
too; occupation and relations still follow the party. Delegates do not see the choice.

The cost depends on the type, the scores of the unit and the income per person of the country: a T-55 is cheaper than an M1A2, a MiG-15 cheaper
than an F-22, and the same soldier costs more in a rich country. Pay follows the income of the country and upkeep is in dollars, so a currency
shock makes the army more expensive. Troops waiting for repair or recovery and aircraft aboard ships count; planned and destroyed units do
not. All figures are game values. Catalog rows and the icon picker show the monthly cost as well. If a country has no status or its linked
economy is off, the panel says so.

Where GDP is not entered the army cost is a "game estimate": it is worked out from the income and population of the country, or from the dollar cost
of the units if income is empty too, and it leaves the treasury. In a committee opened in an earlier version this cost starts at the first start of a
month; no number moves before that. If treasury, income and spending are all empty, no cost is written.

In the country window "Army breakdown" lists the five most expensive types and the total, for the Crisis Staff only; the delegation of the
country sees only the total. In a country that comes from an older committee, the units on the map that day count as "already in the budget";
"Write all of it as spending" adds them too. Where the official spending is known, a line under the army says "The official spending already
includes defence" with the World Bank share; the army on the map comes on top of it. An icon that carries troops can also be made a facility under "Effect on a country"; it starts
without income.

**Reinforce.** The button in the unit panel and in a multiple selection offers ready sizes: +25%, +50%, and "Replace losses" for what
was lost in battle (aircraft lost from a carrier are replaced too, within its capacity). The window shows the cost and what happens to the treasury; if the money is short it warns you but does not
stop you. The cost depends on the type and scores of the unit, and the window also says how much the monthly cost will rise. In a
country with an empty treasury the cost goes to domestic debt. The soldiers leave the labour force. A party without a country, or whose country has the
linked economy switched off, is reinforced free of charge; typing a count by hand is free too.

**Game date and conditions.** Click the chip at the top of the map to enter the game date as DD/MM/YYYY (1/3/2027 works too)
and pick the time (day, night) and weather (clear, rain, fog, storm). The "+1 day", "+1 week" and "+1 month" buttons under
the date move it on with one press; when a month is added, the day is cut to the last day of the month (31 January + 1
month = 28 February). While no date has been entered these buttons are disabled. Treasuries are processed this way too.
Everyone sees the chip at once and cannot change it. Night and
bad weather affect battles: night weakens direct fire and visual detection, rain and fog slow aircraft and artillery, and in a storm
aircraft barely take off.

**Unit state.** In the Units section of an icon, for the Crisis Staff only:
- *Fortification:* trenches cut incoming fire by 25%, a defence network by 40%, in battles and against stand-off strikes alike. It is
  separate from the "Dug in" posture in the battle window, and the two stack. A party that sees the icon gets a shield badge and the words "In trenches".
- *Ammunition:* in a battle, fire is worked out from the ammunition at the start; with "Realistic war" off it does not drop during the
  battle, with it on it fades in a long one (below). Every step the unit fires counts as spending; the report shows the new value,
  applying the result writes it to the icon, and the spending affects the next battle: a howitzer the report shows at "ammo 0"
  cannot fire in the next one. Below 30% fire weakens; with no ammunition left air defense, artillery and ships cannot
  fire and aircraft stay on the ground. "Resupply" refills it. A unit marked "Supply line cut" is weaker and cannot be
  resupplied.
- *Siege:* A unit whose supply line is cut wears down as the game date moves on: it loses 2 points of ammunition and 1 point of
  morale a day. With low morale it fires less and its force breaks sooner. When its ammunition runs out or its morale falls to
  40%, the Crisis Staff sees a white flag on the icon and "May surrender"; delegates do not. It never surrenders by itself. When the line is
  open again the wear stops and the day count starts over. The "Accept surrender" button beside it asks which party takes the unit (the
  surrounding party is already chosen) and shows how many prisoners will be recorded. The unit leaves the map, its monthly cost stops, and
  its soldiers and vehicle crews go into the prisoner ledger. When the unit stood on a facility or a city, the place stays on the map.
  One Ctrl+Z undoes it.
- *Encircled units:* A unit counts as encircled when stronger enemy land units stand within 30 km on at least three of the four sides and
  no friendly unit outside can reach it. A "Cut its supply" button appears in the unit panel and at the top of the War tab, and a newly
  encircled unit is announced when the date moves on or a result is applied. Only you cut the supply; delegates see none of this.
- *Experience:* Green, Trained, Veteran, Elite. A unit that fires and survives moves up a level every two battles.
- *Repair:* part of the lost vehicles, aircraft and ships stay repairable; "Repair N vehicles" brings them back.

**Civilian losses and news bulletin.** For strikes near cities the report estimates civilian casualties and which side's fire caused
them. Use "Copy" on the report's news bulletin to share it with the committee.

**Intelligence.** A sign-in created with a party is already linked to it; you can change the link (sign-ins and groups) on the "Sign-ins" line in the War tab. "Scan with sensors" lists the
enemy icons seen by the party's radars, SAMs, ships and drones; "Show to its sign-ins" reveals an icon to them. Unit counts
on an icon revealed this way are estimates ("~200"). An icon with any non-stealthy unit (tanks, infantry, ships) is seen; a single
stealth aircraft does not hide the tanks next to it. For an icon made only of stealthy units (aircraft, submarines) the list
shows its chance to be seen each battle step.

The scan options decide what the scan looks at: contact (icons within 15 km see each other), visual detection (MANPADS and
AA guns), scanning as in battle (a jammed or out-of-ammunition sensor does not see), the sensors of allied parties, and
parties with a Neutral or Ceasefire relation. The scan report under the result lists the icons that were not seen with the reason, the
icons left out of the scan and the pairs of parties that were not scanned at all. The "Show to its sign-ins" confirmation
says who will see what. The description and image are sent only if the box is ticked; the box affects only the sign-ins of
that reveal, and the sign-ins the icon was revealed to earlier stay as they are. "Show ranges on the map" draws the sensors'
range rings on your screen only (nothing is sent or saved). Icons that were revealed earlier but that no sensor sees any
more are listed under "Revealed but no longer seen" in the scan result. You undo a reveal from there or with "Undo the
intelligence reveal" in the icon's Properties panel. If you duplicate a revealed icon, the
copy does not carry the reveal: only those who saw the icon before the reveal see the copy.

Last known position. When the Crisis Staff undoes an intelligence reveal, the confirmation window offers a "Leave the
last known position" box (unticked by default; it appears only for point items and only if some party would lose the
icon). If it is ticked, the party that can no longer see the icon keeps seeing the position and look it saw until then
(icon, name, estimated count) as a faded mark that does not move; the mark shows when it was last seen, with the game
date and the real time. The mark does not change if the real icon is later moved, edited or deleted, and it carries
nothing the party did not already see. The Crisis Staff sees the marks on the map and in the Intelligence section of the
War tab, can read who each mark is for, and can remove them one by one or all at once; Undo brings a removed mark back.
When the intelligence is revealed to that party again, its mark goes away by itself. A committee keeps at most 500
marks. Marks are kept with save points, backups and project files but not in templates; older saves open unchanged.

**Balance settings.** In the War tab you can change the overall loss rate, air defense strength, stand-off and interception
distances, fortification rates, civilian losses and ammunition use; "Reset to defaults" undoes it. With "Firepower share in
civilian casualties" at 0, civilian losses come from the power level of the fire reaching the target and stop growing beyond
a point in a very large bombardment; at 1 they are proportional to the real damage of artillery, rockets and air strikes. A
new committee starts at 1; an older committee opens with its own setting. With either value the same attack causes about the
same civilian losses whether it comes from one icon or twelve. With "Storm effect" at 1, half of the aircraft take off in a storm and their fire is
halved; 0 makes storms harmless, 1.5 harsher. "Sea blocks direct fire" is on in a new committee; when it is on, land units with
more than 2 km of sea between them cannot fire directly at each other (artillery, ships and aircraft are not affected) and
a ship standing on land cannot fire. "Effect of war on countries" has four settings: Off, Low, Standard, High.
So does "Wear under siege": Off, Slow, Standard, Fast. A new committee starts at Standard; in an older one it stays off until you turn it on.

**Rocket and missile interception.** SAMs, anti-aircraft guns and ships that have the target or the route within range stop
part of the fire of rocket artillery (the ballistic missiles in the ready catalog are in this category too) and of missile
ships against land and sea targets, in battles and in ranged strikes. The more that are fired, the more the defense is
saturated: 40 air defense units stop nearly half of the fire of 60 launchers, 5 SAMs only a few. A unit that intercepts
spends ammunition and cannot intercept without it; its share drops when it also fires at aircraft or kamikaze drones in the
same step. Artillery, mortar, tank, submarine and aircraft fire is not intercepted, and MANPADS and fighters do not
intercept. The report shows the number fired, intercepted and hit in a separate table (per step a launcher counts as one
shot and a missile ship as four; it does not go to delegates). "Missile and rocket interception" (1) in the balance settings
scales the capacity and 0 turns it off. Results against an undefended target do not change.

**Reading the result.** The report's summary line carries a neutral outcome chip: decisive victory, costly victory,
advantage with no decision, stalemate, mutual attrition, mutual collapse or no result. Where possible, losses are split
into killed, wounded and prisoners; for vehicles, equipment abandoned and captured is listed, and so are the killed, wounded and
captured of the crew. The broken side's prisoners
appear in the report's "Prisoners taken by" chip, the bulletin gets one sentence, and applying the result writes them into
that party's **prisoner ledger**. In the War tab each party has a "Prisoners held" list; you can change a count or add a
row by hand. "Release" asks how many go back and to which unit: the unit they were taken from comes first, and those who return join
its recovering list. A surrendered unit is offered at the top and comes back to its old place with its weapons and vehicles, or in
proportion if only some of its people are released (those who cannot make up a full crew stay prisoners). One Ctrl+Z undoes both.

**Withdrawal and shaken units.** An icon whose side broke and which still has lines becomes *shaken* when the result is
applied: its fire drops by 10% in the next battle. It recovers after a battle in which its side does not break; the Crisis
Staff can also clear it in the icon's Units section. Ranged strikes do not change it. Shaken status never reaches delegates.
On the Crisis Staff map a shaken icon carries a small circle with a jagged line in its bottom-left corner (the tooltip says
what it means); it is hidden in presentation mode and in "view as this party".

**Reserves.** Mark an icon as "Reserve" in the battle window and it joins at the step you pick (step 3 by default) or
once its side has lost 25%. Until then it does not fire, cannot be targeted and does not see. Each force needs at least
one icon in the battle from the start.

**Headquarters.** Create a unit type in the "Headquarters / command" category and put it on an icon: friendly icons in its
**command area** fire harder by its command score (+10% at 100). A headquarters does not fire but can be hit; if it falls,
icons in its area fire 8% less. On the map, the selected icon's ring reads "command area".

**Two more settings** (at 0 the old rules apply; the first one is 1 in a new committee): "Morale and cohesion effect" moves
each side's break point (normally 60% losses) with morale, experience, supply, fortification and posture, and the report
shows a "Break point" chip. With "Experience rule" at 1 a unit only gains experience if it took fire and its side did not
break.

**Logistics units.** Create a unit type in the "Logistics unit" category and put it on an icon: friendly icons in its
**supply area** (30 km by default) spend less ammunition in battle, half as much at capacity 100. A logistics unit does not
fire but can be hit.

**Four more settings**: "Fortification share when attacking" (1) sets how
much trenches and defensive networks protect an attacking side; 0.5 protects by half. "Combined arms effect" (1 in a
new committee) makes an icon with infantry, armour, artillery and air within 15 km fire harder, and armour with infantry beside it
takes less from anti-tank missiles. With "Logistics unit reach" (0) at 1, "Resupply" only works for friendly icons inside the
area of a logistics unit. "Repair time" (30 days in a new committee) sets, when a game date is set, how many days pass before vehicles can be
repaired; a waiting row shows the date it will be ready.

Electronic warfare units are also created in the catalog (the "Electronic warfare" category, in the Air defense and sensors
group). They do not fire; enemy radars and network sensors inside the **jamming area** (80 km by default) lose detection by
the jamming score (30 points at 100). With several of them, the strongest counts. Radar hunts seek them out like radars. On
the map their ring reads "jamming area".

A **kamikaze drone** (the "Kamikaze drone / loitering munition" category, in the Air group; 100 km range by default) is a
munition: each one attacks once and is spent. In a battle it dives on enemies within range, mostly vehicles and ships, and
the munitions launch spread over the steps. Munitions not yet launched sit on the ground: artillery, tanks and air attacks
can hit them like vehicles (munitions destroyed on the ground are losses, but stay out of the side's loss rate). It can also
be picked in the Ranged strike window, where the attack is called a "Kamikaze attack"; the window picks the icon, not the
weapon type, so an icon carrying both kamikaze drones and artillery strikes under the old name: put the munitions on a
separate icon to send them alone. Air defense covering its route and target brings it down: anti-aircraft guns work best,
MANPADS less but more than SAMs, SAMs less; ships help with their close-in defense (as much as a few anti-aircraft guns),
and fighters too. The share stopped does not depend on the number of steps. Electronic warfare jams part of the survivors and spoils their accuracy; a munition with a
high countermeasures score resists that. Against an undefended target it does heavy damage; against a strong layered defense
most are shot down. Those shot down or jammed are spent as well; when the result is applied the spent munitions leave the
icon but do not count as losses. The report has a separate table with sent, shot down, jammed, hit and losses caused (it does
not go to delegates). "Kamikaze drone interception strength" (1) in the balance settings scales the interception capacity.

An **aircraft carrier** (the "Aircraft carrier" category, in the Naval group; 600 km range by default, the combat radius of
its air wing) makes no attacks itself; its close-in defense only fires at aircraft and kamikaze drones diving on it, and its
air wing attacks enemies within range like aircraft. The ship's radar and early-warning reach is 150 km (600 km is the wing's
radius, not a spotting range). Wing size comes from the
command score (12 aircraft per ship at 50), striking power from damage. SAMs, anti-aircraft guns, MANPADS, ship fire and
scrambling fighters shoot aircraft down; aircraft lost do not fly again in that battle, so the carrier strikes weaker, but
the ship is not spent and air wing losses stay out of the table, the loss rate and the casualty tally. Aircraft on a sunken
ship go down with it. The ship itself is a large naval target: its health, armor and countermeasures scores decide how much
it takes. It can also be picked in the Ranged strike window; when only carriers strike, the attack is called a "Carrier air
strike". A defending carrier meets an incoming flight the way fighters do. The air wing spends ammunition like aircraft (25 points
for each step it fires) and a ship line stops its icon from advancing: keep the carrier on a separate naval icon. The report has a separate table with the wing's
aircraft, aircraft lost and losses caused (it does not go to delegates). The ready catalog has 26 Western and 9 Eastern
carriers and 11 Western and 7 Eastern kamikaze drones, told apart by the bloc filter. In a type built from scratch,
Eastern and Western carriers are told apart by the type's name.

**Choosing a carrier's air wing**. The abstract air wing above still works on a carrier without a chosen air
wing. In the Units section of an icon, a carrier line has an "Air wing" section below it: there you pick how many of which
fighter, helicopter and drone types the ship carries ("Pick from the catalog" works too). Bombers and kamikaze drones do not
embark; for a ship carrying kamikaze drones, add the munitions to the icon as a separate line. Capacity is the number of
ships times "Aircraft per ship (max)" on the type card (40 when left empty). The indicator reads like "48/64"; over capacity
a warning appears in both languages and the change is not saved, and lowering the ship count goes through the same check.
On a ship from the ready catalog whose record carries a suggested air wing, an "Add the suggested air wing" button appears and
also adds the types the committee does not have yet. A carrier with a chosen air wing gets no abstract wing: each aircraft
takes off with its own type, range and scores, and all the rules of that type (air defense, interception, dogfights, air
superiority, stand-off fire, ammunition) apply unchanged. In the Start a battle and Ranged strike windows, the "Aircraft
taking off from carriers" section asks how many of each type take off. The default is all; a type set to 0 stays aboard and
takes no part. A carrier meeting an incoming flight lists only its fighters. The report's type-by-type table shows aboard,
took off, shot down, lost with the ship and losses caused. When the result is applied, aircraft shot down or lost with the
ship are removed from the carrier for good. A sunken ship takes the aircraft aboard and in the air with it in proportion to
the ships lost: there is no deck left to land on. "Simulate again" runs with the same take-off choice. A delegate who sees the
icon sees the air wing below the ship line as name, type and count; scores, capacity, the take-off choice and the report do
not go to them. "Remove the air wing" returns the ship to the abstract air wing. A ship whose air wing is empty does not
attack. The card's capacity cannot be lowered below the air wings on ships, and the category of a carrier type carrying an
air wing, or of a type aboard, cannot be changed to one that does not fit until the air wing is removed (the error in both
languages says how many icons are affected). Aircraft over capacity do not take off. On a carrier with a chosen air wing, the
icon's range strip and the range ring on the map show the longest range of the aircraft aboard, and their value is added.
In the report, the "Took off" column counts aircraft that took off and were in the air: an aircraft shot down counts as
having flown even if it found no target in range, and it is removed from the ship. The window says when a ship with every
type set to 0 will not attack, and the report shows the air wing kept aboard in the table. Balance note: a suggested air wing
from the ready catalog is a real ship's air wing (34-54 aircraft) and strikes several times harder than the same ship's
abstract wing (6 + 0.12 x command per ship, that is 10-17 aircraft). In a balanced committee, consider both sides' ships
before adding it.

Two more settings (at 0 the old rules apply; a new committee starts at 1 and 0.6). With "Air superiority in battle" at 1, each
step compares the fighter strength both sides have in the air; if one side is 1.5 times stronger or more, the other side's
ground-attack aircraft lose up to half of their effect, and the report gets an "Air superiority" note. With "Share of wounded
who return" above 0, that share of the wounded waits on the icon as "recovering wounded" once the result is applied; the
"Wounded return" button next to the repair button in the Properties panel brings them back to the unit (once the repair
time has passed, if a game date is set).

**Realistic war.** It is on in a new committee; an older committee keeps the old rules and exactly the same results until you turn it
on (War tab, Balance settings). When it is on:

- Infantry within 4 km can hurt armour: a little in the open, clearly in cities and rough ground.
- The attacker hits harder in the first steps. If both sides are on the defensive, direct fire is halved.
- Fire changes gradually as the distance nears a unit's range, so moving an icon slightly does not make the result jump.
- In battles longer than six steps fire fades as ammunition runs out. A unit that starts short of ammunition weakens sooner.
- SAMs and anti-aircraft guns are stronger against kamikaze drones: 4 batteries and 12 guns bring down more than half of a wave of 100.
- Sending kamikaze drones on one icon or on ten gives the same result.
- The jamming score keeps working above 50: a jammed sensor does not go blind at once, the share it sees falls as the score rises.
- Tank armour keeps making a clear difference against tank guns above 50 points; each further point gains a little less.
- In city fighting civilian losses grow with the size of the battle.
- At the top of the report "Why it ended this way" gives up to three reasons, such as the decisive unit, superior numbers or
  infantry that could not hurt armour.

"Fire on aircraft and submarines by share seen" is also on in a new committee. Whether aircraft and submarines are seen is no longer a
roll; the engine works out how much of them is seen. Putting an air force on ten icons or on one does not change the result.
Enemy aircraft also share out their sorties by the strength on each icon and its distance, not by the number of icons.

These settings also start on in a new committee: 60% of the wounded return, vehicles are repaired in 30 days, the sea blocks direct
fire, and air superiority, combined arms and morale effects apply.

A submarine can strike from afar with "Realistic war" on, but only units at sea, facilities without units and cities. With the same
setting helicopters, drones and submarines hunt submarines within 40 km.

**Time, weather and duration.** In the battle and strike windows you can change the time of day and the weather for that calculation
only; otherwise the committee's apply. The report says roughly how many days the battle lasted (a step is half a day). Once the result is
applied, the "Advance the date 3 days" button beside it moves the game date on by that much; if you do not press it the date stays.

On a unit card, one sentence under each score says what that score changes in battle and from where on it changes nothing. The numbers
in it are worked out by the engine with your committee's balance settings.

**Cost of replacing the losses.** The report gives the cost of replacing each side's losses at today's prices. Vehicles that can be
repaired and wounded who will return are not counted. Once the result is applied, the sign-ins of the unit's own side that play the paying
country (its delegation) read the cost for their own unit in the icon's panel. The other side does not see it, and neither does a party that has not
been told which country it is tied to: the currency would give that country away.

Terrain data is downloaded on the first battle and kept on the server. Without internet the engine assumes flat ground and
says so in the report.
