import { DwgReader, Line, LwPolyline, Polyline, MText, TextEntity } from "@node-projects/acad-ts"

type XY = { x: number; y: number }
const xy = ({ x, y }: XY) => ({ x, y })
export type DrawingEntity = { vertices: XY[]; shape: boolean } | { startPoint: XY; text: string }

export function readDwg(bytes: ArrayBuffer) {
  const doc = DwgReader.readFromStream(bytes)
  const entities: DrawingEntity[] = []
  for (const entity of doc.entities || []) {
    if (entity instanceof Line) {
      entities.push({ vertices: [xy(entity.startPoint), xy(entity.endPoint)], shape: false })
    } else if (entity instanceof LwPolyline || entity instanceof Polyline) {
      entities.push({ vertices: entity.getPoints(16).map(xy), shape: entity.isClosed })
    } else if (entity instanceof TextEntity || entity instanceof MText) {
      entities.push({
        startPoint: xy(entity.insertPoint),
        text: entity instanceof MText ? entity.plainText : entity.value,
      })
    }
  }
  return entities
}
