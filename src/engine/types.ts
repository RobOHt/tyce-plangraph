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
}

/** Everything read from one page before any meaning is given to it. */
export interface PageMarks {
  /** 1-based page number in the file. */
  page: number;
  width: number;
  height: number;
  runs: TextRun[];
  circles: Circle[];
}

export interface Sheet {
  page: number;
  /** Sheet number as printed in the title block, for example "A-501". Null when none could be read. */
  number: string | null;
  width: number;
  height: number;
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
  /** Drawings whose own number could not be read, for example because the text is drawn as lines. */
  unread: number;
  sheets: Sheet[];
  titles: DetailTitle[];
  callouts: Callout[];
}
