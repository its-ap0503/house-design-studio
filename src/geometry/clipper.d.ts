declare module 'clipper-lib' {
  export interface IntPoint { X: number; Y: number }
  export type Path = IntPoint[];
  export type Paths = Path[];
  export class PolyNode {
    Contour(): Path;
    Childs(): PolyNode[];
    IsHole(): boolean;
    IsOpen: boolean;
  }
  export class PolyTree extends PolyNode {}
  export class Clipper {
    constructor(init?: number);
    StrictlySimple: boolean;
    PreserveCollinear: boolean;
    AddPath(path: Path, type: number, closed: boolean): boolean;
    AddPaths(paths: Paths, type: number, closed: boolean): boolean;
    Execute(clip: number, solution: Paths | PolyTree, subjFill?: number, clipFill?: number): boolean;
    static Area(path: Path): number;
    static CleanPolygon(path: Path, distance?: number): Path;
    static CleanPolygons(paths: Paths, distance?: number): Paths;
    static SimplifyPolygon(path: Path, fill?: number): Paths;
    static Orientation(path: Path): boolean;
    static ReversePath(path: Path): void;
    static OpenPathsFromPolyTree(tree: PolyTree): Paths;
  }
  export class ClipperOffset {
    constructor(miterLimit?: number, arcTolerance?: number);
    AddPath(path: Path, join: number, end: number): void;
    AddPaths(paths: Paths, join: number, end: number): void;
    Execute(solution: Paths, delta: number): void;
  }
  export const ClipType: { ctIntersection: 0; ctUnion: 1; ctDifference: 2; ctXor: 3 };
  export const PolyType: { ptSubject: 0; ptClip: 1 };
  export const PolyFillType: { pftEvenOdd: 0; pftNonZero: 1; pftPositive: 2; pftNegative: 3 };
  export const JoinType: { jtSquare: 0; jtRound: 1; jtMiter: 2 };
  export const EndType: { etOpenSquare: 0; etOpenRound: 1; etOpenButt: 2; etClosedLine: 3; etClosedPolygon: 4 };
}
