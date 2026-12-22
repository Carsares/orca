export type StructuredAgentSessionCloseOutcome = {
  stopped: boolean
  closeAttempted: boolean
  reason?: string
  /** The close cut a start whose acquire had not returned: true once that start has ended and its
   *  exit is proven, false when it ended without that proof. */
  whenStartEnds?: Promise<boolean>
}
