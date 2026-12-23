import type {
  CreateVenvResult,
  KernelFrameEvent,
  KernelStartResult,
  PythonEnvironment,
  PythonEnvironments
} from '../../../shared/editor/notebooks/notebook-kernel-types'

export type NotebookApi = {
  listPythonEnvironments: (args: {
    filePath: string
    rootPath: string | null
    /** False until the notebook is trusted: workspace envs are then listed without running them. */
    runWorkspaceInterpreters: boolean
  }) => Promise<PythonEnvironments>
  describePython: (args: { path: string }) => Promise<PythonEnvironment | null>
  startKernel: (args: { filePath: string; python: string }) => Promise<KernelStartResult>
  installIpykernel: (args: { python: string }) => Promise<{ ok: boolean; detail: string }>
  createVenv: (args: {
    filePath: string
    rootPath: string | null
    python: string
  }) => Promise<CreateVenvResult>
  execute: (args: { filePath: string; code: string }) => Promise<void>
  interrupt: (args: { filePath: string }) => Promise<void>
  shutdownKernel: (args: { filePath: string }) => Promise<void>
  onKernelFrame: (callback: (event: KernelFrameEvent) => void) => () => void
}
