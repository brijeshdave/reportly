// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync queue: one job per sync, started by a person or by the clock. Its own
// queue, because reading a large Snipe-IT would hold up the housekeeping.
import { Queue, Worker, type Job } from "bullmq";

import { queueConnection } from "@/core/queue/connection.js";
import { type SyncJob, runSync } from "@/features/device-sync/service.js";

export const DEVICE_SYNC_QUEUE = "device-sync";
const SYNC_JOB = "sync";

let queue: Queue | null = null;

export function getDeviceSyncQueue(): Queue {
  queue ??= new Queue(DEVICE_SYNC_QUEUE, {
    connection: queueConnection(),
    defaultJobOptions: { removeOnComplete: 20, removeOnFail: 50 },
  });
  return queue;
}

export async function enqueueSync(data: SyncJob): Promise<void> {
  await getDeviceSyncQueue().add(SYNC_JOB, data);
}

export function createDeviceSyncWorker(): Worker {
  return new Worker(
    DEVICE_SYNC_QUEUE,
    async (job: Job) => {
      if (job.name === SYNC_JOB) await runSync(job.data as SyncJob);
    },
    { connection: queueConnection() },
  );
}

export async function closeDeviceSyncQueue(): Promise<void> {
  if (queue) await queue.close();
}
