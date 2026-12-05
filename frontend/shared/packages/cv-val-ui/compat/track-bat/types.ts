export type { BatDetectedObject, ImageSource } from '@backend/cv-val/detectors/types';

export interface Point {
  x: number;
  y: number;
}

export interface Vertices {
  topLeft: Point;
  topRight: Point;
  bottomLeft: Point;
  bottomRight: Point;
}
