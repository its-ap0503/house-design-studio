/** The guide as data: topics with short parts. `**…**` marks what is written on the screen. */
export interface Topic {
  id: string;
  title: string;
  parts: { title: string; text?: string; steps?: string[] }[];
}

export const GUIDE: Topic[] = [
  {
    id: 'start', title: 'Start here', parts: [
      { title: 'Three ways to begin', steps: ['Pick one of the 1,060 ready homes on the start page. It opens as a normal design in which everything can be changed.', 'Choose **Empty plot** and draw the house yourself.', 'Choose **Trace a plan** and draw over a PDF, a scan or a photo.'] },
      { title: 'Finding a ready home', text: 'Type what you want in the search box, such as "brick 3 bed courtyard", or use the filters. Click a home to see its plans and rooms. Choose another style or colours there before you open it.' },
      { title: 'Nothing can break', text: 'Ctrl+Z takes back any step, and the arrows beside the name do the same. A copy of unsaved work is kept while you design, so a power cut costs you a few seconds at most.' },
    ],
  },
  {
    id: 'draw', title: 'Draw rooms and walls', parts: [
      { title: 'The quick way', steps: ['Open **Build** on the left and click **Room**.', 'Drag a rectangle on the plan. While dragging you can type a size, such as 4x3.', 'Draw the next room against it. Shared walls join by themselves.'] },
      { title: 'Wall by wall', text: 'Press W, click where the wall starts and click again at every corner. Type a length and press Enter for an exact wall. Esc finishes.' },
      { title: 'Move and resize', text: 'Drag a wall and the walls joined to it follow. Hold Alt to move without snapping. The arrow keys nudge what is selected by 5 cm, or 50 cm with Shift.' },
      { title: 'More floors', text: 'Open **Floors** on the left and add a floor. It can start with the same outside walls. Page Up and Page Down go from floor to floor.' },
      { title: 'Doors, windows, stairs and roofs', text: 'Click a tile under **Build**, then point at a wall and click. Space swaps the hinge side of a door. For a roof, click the house to cover all of it, or drag a rectangle over a part.' },
    ],
  },
  {
    id: 'trace', title: 'Trace a plan', parts: [
      { title: 'From a PDF or a picture', steps: ['Choose **Trace a plan** on the start page, or in the menu at the top left.', 'Choose the file. If a PDF has several pages, click the page with the floor plan.', 'Click two points whose distance you know, such as the ends of a wall with a dimension.', 'Type that length. The drawing now has its true size and is locked in place.', 'Draw the walls over it.'] },
      { title: 'Several floors', text: 'Each floor can have a plan of its own. Go to the floor first, then trace.' },
    ],
  },
  {
    id: 'interior', title: 'Furniture and finishes', parts: [
      { title: 'Furnish in one step', text: 'Select a room and choose **Furnish this room** on the right, or press Ctrl+K and type "furnish" for the whole house. Pick a style and a level. Your own pieces can stay.' },
      { title: 'Place pieces yourself', text: 'Open **Furnish** on the left and click a piece, then click in the plan or in 3D. R turns it and M mirrors it. Hold Shift to place several.' },
      { title: 'Change a piece', text: 'Click it. Its size, options and the material of each part are on the right.' },
      { title: 'Paint, floors and tiles', text: 'Open **Finishes** on the left, choose a material and click a floor, a wall or a piece. Hold Shift to paint every wall of a room. Colour, shine, size and joints of a material can be changed.' },
      { title: 'Whole styles', text: 'Open **Styles** on the left to change the colours and materials of a room or of the outside at once.' },
    ],
  },
  {
    id: '3d', title: 'Look around in 3D', parts: [
      { title: 'Three ways to look', steps: ['Shift+1 shows the whole house.', 'Shift+2 looks into the floor from above, without the roof.', 'Shift+3 walks through at eye height: W A S D to walk, drag to look around, double-click to go somewhere.'] },
      { title: 'Light', text: 'With nothing selected, set the time, the date and the sky on the right. The sun stands where it really would in your city. Lamps can be switched on and off.' },
      { title: 'Photo quality', text: 'When the view stands still, it slowly turns into a photo. Shift+P switches this on and off.' },
    ],
  },
  {
    id: 'structure', title: 'Structure', parts: [
      { title: 'What it does', text: 'It sets out columns, beams, slabs and footings, then makes each one strong enough for its load, wind and earthquakes by the building code you choose.' },
      { title: 'How to use it', steps: ['Open **Structure** and press **Set out the structure**.', 'Colours show how much of its strength each part uses. Click a part to read every check in words.', 'Change the size of a part, the soil, the earthquake zone or the concrete on the right. Everything is worked out again.'] },
      { title: 'Before you build', text: 'These are sizes for early design. Soil tests and a licensed structural engineer have to confirm them.' },
    ],
  },
  {
    id: 'blueprints', title: 'Blueprints', parts: [
      { title: 'Ready sheets', text: 'Open **Blueprints**. Plans, elevations, sections, room walls, schedules and structural sheets are made from the design and follow every change.' },
      { title: 'Look and paper', text: 'Choose ink, colour or blueprint, the paper size and the scale on the right. Fill in the project, the revision and your notes for the title block.' },
      { title: 'Save or print', text: 'Save all sheets as one PDF, or as DXF for CAD programs, SVG or PNG. Printing at 100 % keeps the scale true.' },
      { title: 'Your own sections', text: 'Draw a **Section line** on the plan. A section through the house appears among the sheets.' },
    ],
  },
  {
    id: 'services', title: 'Wiring and water', parts: [
      { title: 'All points in one step', steps: ['Open **Build** on the left and then **Electricity and water**.', 'Click **Set out all points**. Switches go beside the doors, sockets where beds, desks and machines need them, taps and drains behind basins and toilets.', 'Open **Blueprints**. Plans for the electrician and the plumber, circuits with their breakers, and drains are now among the sheets.'] },
      { title: 'Change a point', text: 'Drag it along the walls, or click it and change its height, kind or power on the right. What you moved or placed yourself stays when points are set out again.' },
      { title: 'Which switch for which lamp', text: 'Click a switch board: lines show what it turns on. **Choose lamps and fans** lets you click the ones it should turn on.' },
      { title: 'Add points', text: 'Click a tile under **Electricity and water** and then the plan. A new lamp goes on with the others of its room.' },
      { title: 'See or hide them', text: 'The eye at the top right of the plan shows and hides electrical and water points.' },
      { title: 'Before work starts', text: 'Circuits, wires and pipe sizes are preliminary. A licensed electrician and a plumber have to check them.' },
    ],
  },
  {
    id: 'render', title: 'Photos and films', parts: [
      { title: 'A photo', steps: ['Open **Render** and pick a view on the left. Every room and side of the house is there.', 'Move the camera, choose the lens and the time of day.', 'Choose the size, up to 8K, and make the picture.', 'Change brightness, warmth and glow afterwards without waiting again.'] },
      { title: 'More kinds of pictures', text: '360° pictures can be looked around in. Floors from above show a floor without its ceiling. Several views or times of day can be made in one go.' },
      { title: 'A film', text: 'Switch to **Film** at the top. A house tour or a day from sunrise to dusk is one click away. Change the scenes, their movement and length on the timeline and play it before making it.' },
      { title: 'Quick or photo', text: 'Quick films are drawn by the graphics card and take minutes. Photo films trace the light in every frame, look best and can take hours.' },
    ],
  },
  {
    id: 'insights', title: 'Cost, light and comfort', parts: [
      { title: 'What it tells', text: 'Open **Insights** for the cost, areas and plot limits, daylight, heat, sound, ease of use, vastu, electricity and sun power, water and carbon.' },
      { title: 'Improve in one click', text: 'Where the app knows a remedy, a button makes the change. You can take it back.' },
      { title: 'Your own prices', text: 'The rates are typical ones. Change them to those of your town, or set how dear building is there with **Prices here**. The table can be saved for Excel.' },
    ],
  },
  {
    id: 'files', title: 'Files and privacy', parts: [
      { title: 'Where designs are', text: 'A design is one .house file that you save where you like. After the first save the app keeps saving it every few minutes. You can change how often under **Save by itself** in **Settings**.' },
      { title: 'Other programs', text: 'Blueprints give PDF and DXF. **Save as 3D model (GLB)** in the menu gives the whole house to Blender, SketchUp and other 3D programs.' },
      { title: 'Nothing leaves this computer', text: 'The app works without the internet, has no account and sends nothing anywhere.' },
    ],
  },
  {
    id: 'speed', title: 'Speed and graphics', parts: [
      { title: 'With or without a graphics card', text: 'The app uses the graphics card when there is one and works on the processor alone when there is not. Photos then take longer but look the same.' },
      { title: 'If 3D feels slow', text: 'Set **Detail** to **Light** in **Settings**, or switch off **Photo quality when the view rests** with Shift+P.' },
      { title: 'On a laptop', text: 'Plug it in before making photos and films. On battery Windows often slows the graphics card down.' },
    ],
  },
];
