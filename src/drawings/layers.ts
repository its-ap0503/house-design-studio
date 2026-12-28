/** What a layer of a drawing is called: in a PDF reader for everyone, and in CAD programs the way architects' offices name theirs. */
export interface Layer {
  name: string;
  cad: string;
  /** Colour number in CAD programs. 7 is black on white and white on black. */
  color: number;
}

const L = (name: string, cad: string, color = 7): Layer => ({ name, cad, color });

const LAYERS: Record<string, Layer> = {
  wall: L('Walls', 'A-WALL'), door: L('Doors', 'A-DOOR'), window: L('Windows', 'A-GLAZ', 4), glass: L('Glass', 'A-GLAZ-PATT', 4), void: L('Openings in floors', 'A-FLOR-OPEN', 8), stair: L('Stairs', 'A-FLOR-STRS'), railing: L('Railings', 'A-FLOR-HRAL'),
  furniture: L('Furniture', 'A-FURN', 8), ceiling: L('Ceilings and lamps', 'A-CLNG', 6), roof: L('Roofs', 'A-ROOF'), planting: L('Plants', 'L-PLNT', 3), landscape: L('Garden', 'L-SITE', 3), site: L('Plot and road', 'C-PROP', 2), ground: L('Ground', 'C-TOPO'),
  slab: L('Floors', 'S-SLAB', 8), column: L('Columns', 'S-COLS'), beam: L('Beams', 'S-BEAM', 5), footing: L('Foundations', 'S-FNDN', 5), rebar: L('Reinforcement', 'S-RBAR', 1), grid: L('Grid lines', 'S-GRID', 1), below: L('Floor below', 'A-FLOR-BLOW', 9),
  electrical: L('Electrical', 'E-POWR', 1), service: L('Water and electricity', 'M-PIPE', 1), pattern: L('Surface patterns', 'A-ELEV-PATT', 9), view: L('Views', 'A-ELEV'), outline: L('Outlines', 'A-ELEV-OTLN'), beyond: L('Beyond the cut', 'A-SECT-BYND', 8),
  cut: L('Cut pieces', 'A-SECT-MCUT'), 'cut-fine': L('Cut finishes', 'A-SECT-FINE'), section: L('Section marks', 'A-ANNO-SECT', 1), dimension: L('Dimensions', 'A-ANNO-DIMS', 3), level: L('Heights', 'A-ANNO-LEVL', 3),
  label: L('Room names', 'A-ANNO-ROOM'), text: L('Texts', 'A-ANNO-TEXT'), note: L('Notes', 'A-ANNO-NOTE'), mark: L('Door and window marks', 'A-ANNO-MARK', 1), symbol: L('Symbols', 'A-ANNO-SYMB'), table: L('Tables', 'A-ANNO-SCHD'), sheet: L('Sheet and title block', 'A-ANNO-TTLB'),
};

export const layerOf = (id: string | undefined): Layer => LAYERS[id ?? ''] ?? LAYERS.symbol!;
