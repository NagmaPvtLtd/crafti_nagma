import { JobQueue } from "./JobRunner.util";

/**
 * @function JobQueueCheckJobs
 * @description Runs one worker iteration: recover stuck jobs, take the next
 *              due pending job, process it, and clean one completed row when
 *              the queue is idle.
 *
 * @returns {Promise<void>} Resolves when the iteration ends
 */
export default async function JobQueueCheckJobs(): Promise<void> {
  await JobQueue.checkJobExists();
}
