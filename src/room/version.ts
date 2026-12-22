// The room comes in two versions with the same controls: `blender` (modelled and lit in Blender, this
// folder) and `code` (the first version, drawn entirely in code, in ./classic). Each loads only when chosen.

import type { Stage as BlenderStage } from './stage'
export type { StageState } from './stage'

/** What the controls need from either version. */
export type Stage = Pick<BlenderStage, keyof BlenderStage>

export type Version = 'blender' | 'code'
export const VERSIONS: { id: Version; label: string; title: string }[] = [
  { id: 'blender', label: 'Blender', title: 'Modelled and lit in Blender' },
  { id: 'code', label: 'OpenGL', title: 'The first version, drawn entirely in code' },
]

export function versionFromAddress(): Version {
  return new URLSearchParams(location.search).get('version') === 'code' ? 'code' : 'blender'
}

export async function createStage(version: Version, canvas: HTMLCanvasElement, calm: boolean): Promise<Stage> {
  const { Stage } = version === 'code' ? await import('./classic/stage') : await import('./stage')
  return new Stage(canvas, calm)
}
