# House Design Studio

A Windows app to design a whole house: rooms and furniture, the outside, the structure that holds it up, wiring and water, and the drawings to build it.
It needs no account and no internet, and everything stays on your PC.

![The drawing board: plan and 3D side by side](docs/pictures/board.webp)

## Download and install

### [⬇ Download for Windows](https://github.com/its-ap0503/house-design-studio/releases/latest/download/House-Design-Studio-Setup.exe)

Windows 10 or 11, 64 bit. About 170 MB. No administrator password needed.

1. **Download.** Click the link above. The file `House-Design-Studio-Setup.exe` goes to your *Downloads* folder.
   If Edge says it "isn't commonly downloaded", point at the file in the downloads list, then choose **⋯**, **Keep**, **Show more**, **Keep anyway**.
2. **Open the file.** If a blue window says "Windows protected your PC", choose **More info**, then **Run anyway**.
   Windows shows this because the app is new and not signed with a paid certificate.
3. **Install.** Leave *Only for me* chosen, then press **Next**, **Install** and **Finish**. The app opens, and its icon is on your desktop.
4. **Start designing.** Pick one of the ready homes and change it, or choose **Empty plot** to draw your own.

<details>
<summary>It did not work, or you want something else</summary>

- **There is no *Run anyway*, and Windows says Smart App Control blocked it.** Some Windows 11 PCs block every app that is not signed, and Windows cannot make an exception for one app.
  The portable version is blocked too. Use another PC, or read [Microsoft's page](https://support.microsoft.com/windows/smart-app-control-faq-285ea03d-fa88-4d56-882e-6698afdb7003) before you change that setting.
- **It is a work or school PC.** The people who look after it may have to allow the app.
- **Without installing.** Take the file ending in `portable.exe` from the [newest version](https://github.com/its-ap0503/house-design-studio/releases/latest) and open it.
- **A newer version.** Download and install again in the same way. Your designs stay.
- **Removing it.** Windows *Settings*, *Apps*, *Installed apps* (*Apps & features* in Windows 10), *House Design Studio*, *Uninstall*. Your designs stay on the PC.
- **Mac, Linux, phone.** There is no version for these.

</details>

## What it does

- 1,060 furnished homes to start from: 100 modest, 500 medium, 460 high-end. Every wall, colour, texture, roof and piece of furniture can be changed.
- Plan and 3D side by side, 250 finishes, 347 pieces of furniture, ready-made styles for rooms and whole houses.
- Columns, beams, slabs and footings set out in one press and checked against Indian, American or European codes.
- Switches, sockets, circuits, taps, pipes and drains set out in one press.
- Blueprints to scale as PDF and DXF: plans, elevations, sections, schedules, structure, wiring, water.
- Photos up to 8K, 360° pictures and films, with the graphics card or without one.
- Cost, daylight, heat, sound, vastu, power and water at a glance, with changes made in one click.

| | |
|---|---|
| ![Homes to start from](docs/pictures/homes.webp) | ![Blueprints](docs/pictures/blueprints.webp) |
| ![Structure](docs/pictures/structure.webp) | ![A photo made with it](docs/pictures/photo.webp) |

Structural sizes and costs are estimates for early design. A licensed engineer has to confirm them before building.

## For developers

`npm install`, `npm run tools`, `npm run dev`. The rest is in [COMMANDS](docs/COMMANDS.md), the code is explained in [CODE](docs/CODE.md), and what is done and next in [ROADMAP](docs/ROADMAP.md).

## Licence

House Design Studio is open source under the [GNU General Public License 3](LICENSE), © 2026 Alok Pandey. You may use, change and share it. Whoever passes on the app or a changed version has to do so under the same licence, with the source code and the [notices](NOTICE).
Versions up to 1.2.1 came under the Apache License 2.0.
It comes without any warranty. The houses, drawings and pictures you make with it are yours.
Parts by others keep [their own licences](public/licences.txt); [LICENSING](docs/LICENSING.md) lists what was checked. To help, see [CONTRIBUTING](CONTRIBUTING.md).
