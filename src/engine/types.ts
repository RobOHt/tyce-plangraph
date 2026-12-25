/** All coordinates are page points after the page's own rotation, origin top left, y down. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One run of text as it is drawn on the sheet. */
export interface TextRun {
  str: string;
  /** Centre of the run. */
  cx: number;
  cy: number;
  /** Length along the baseline and font size, both in points. */
  len: number;
  size: number;
  /** Direction of the baseline on screen, in radians. 0 reads left to right. */
  angle: number;
  /** Axis aligned box around the run. */
  box: Box;
}

export interface Circle {
  cx: number;
  cy: number;
  r: number;
  /** Directions, in radians, in which something solid sticks out of the circle, such as an arrowhead. */
  pointers?: number[];
  /** Set for a square or a triangle, which some offices use as markers. `facing` is where one of its sides points, in radians. */
  corners?: 3 | 4;
  facing?: number;
  /** A line runs through the middle, as in a marker with a number above a sheet. Height marks have two of those. */
  split?: boolean;
  /** Not drawn at all: a number over a sheet number with an open arrow beside them, which some offices use as a marker. */
  open?: boolean;
}

/** Everything read from one page before any meaning is given to it. */
export interface PageMarks {
  /** 1-based page number in the file. */
  page: number;
  width: number;
  height: number;
  runs: TextRun[];
  circles: Circle[];
  /** Markers with nothing in them that can be read, because their lettering is drawn as lines. */
  blank?: number;
  /** How many paths are drawn on the page. Many paths and hardly any text means the lettering is drawn as lines. */
  paths?: number;
}

export interface Sheet {
  page: number;
  /** Sheet number as printed in the title block, for example "A-501". Null when none could be read. */
  number: string | null;
  width: number;
  height: number;
  /** Markers on it that can be seen and not read, because their lettering is drawn as lines. */
  blank?: number;
}

/** The numbered title under a detail, section or elevation. */
export interface DetailTitle {
  page: number;
  /** The number or letter in the marker, for example "4" or "B". */
  id: string;
  /** The drawing's name printed beside the marker. */
  name: string;
  /** Marker and name together. */
  box: Box;
  nameBox: Box;
  /** A circle or a scale shows that it is a title. Without either it may be a line of a table. */
  sure: boolean;
}

export type CalloutKind =
  /** Detail over sheet inside a marker. */
  | 'bubble'
  /** Written out in a note, such as "Detail 4/A-501". */
  | 'text'
  /** A note that names a sheet and no detail, such as "See Sheet S3". */
  | 'sheet';

export type CalloutStatus =
  /** The sheet is in the set, and so is the detail when one is named. */
  | 'found'
  /** The sheet is in the set but no detail with that number could be read on it. */
  | 'no-detail'
  /** No sheet with that number is in the set. */
  | 'no-sheet';

export interface Callout {
  id: string;
  page: number;
  kind: CalloutKind;
  /** Null when only a sheet is named. */
  detail: string | null;
  sheet: string;
  /** The words around it, exactly as printed. */
  printed: string;
  /** One box per printed line. */
  boxes: Box[];
  status: CalloutStatus;
  target: { page: number; box: Box | null; name: string } | null;
}

export interface PlanGraph {
  /** Drawings whose own number could not be read. */
  unread: number;
  /** Drawings with next to no text, because their lettering is drawn as lines or is part of a picture. */
  silent: number;
  /** Markers whose lettering is drawn as lines, so they can be seen and not read. */
  blank: number;
  /** True when so many of the sheets it names are missing that the file must be part of a larger set. */
  part: boolean;
  /** Sheets that are in the set's own list of sheets and not in the file. */
  listed: string[];
  sheets: Sheet[];
  titles: DetailTitle[];
  callouts: Callout[];
}
