import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { once } from "node:events"
import { Queue, Worker } from "bullmq"
import { Redis } from "ioredis"

test("a worker processes a job using the shared Redis connection", { timeout: 15000 }, async (t) => {
  const connection = new Redis("redis://127.0.0.1:6379", { maxRetriesPerRequest: null })
  const name = "ci-" + randomUUID()
  const queue = new Queue(name, { connection })
  const worker = new Worker(name, async (job) => job.data.id, { connection, concurrency: 5 })
  t.after(async () => {
    await worker.close()
    await queue.close()
    connection.disconnect()
  })

  const completed = once(worker, "completed", { signal: t.signal })
  const payload = { id: randomUUID() }
  const queued = await queue.add("check", payload, {
    attempts: 2,
    backoff: { type: "exponential", delay: 100 },
    removeOnComplete: true,
    removeOnFail: true,
  })
  const [job, result] = await completed
  assert.equal(job.id, queued.id)
  assert.equal(result, payload.id)
})
