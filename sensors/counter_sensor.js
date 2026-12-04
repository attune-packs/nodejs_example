#!/usr/bin/env node
"use strict";

const { randomUUID } = require("node:crypto");
const { delimiter, join } = require("node:path");
const { pathToFileURL } = require("node:url");

async function loadSdk() {
  // Attune installs npm dependencies outside the pack and exposes them on
  // NODE_PATH. Node's ES module resolver does not search NODE_PATH.
  const runtimeModules = process.env.NODE_PATH?.split(delimiter)[0];
  if (runtimeModules) {
    const sdkEntry = join(runtimeModules, "attune-sdk", "dist", "index.js");
    return import(pathToFileURL(sdkEntry).href);
  }
  return import("attune-sdk");
}

async function readBootstrap() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 32 * 1024 * 1024) throw new Error("Sensor bootstrap exceeds 32 MiB");
    chunks.push(chunk);
  }
  let bootstrap;
  try {
    bootstrap = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Invalid sensor bootstrap JSON");
  }
  if (!bootstrap?.config || typeof bootstrap.config !== "object" ||
      Array.isArray(bootstrap.config) || !Array.isArray(bootstrap.triggers)) {
    throw new Error("Sensor bootstrap requires config and triggers");
  }
  return bootstrap;
}

async function main() {
  const { AsyncPollingSensor, runSensor } = await loadSdk();

  class CounterSensor extends AsyncPollingSensor {
    cachePath = "/api/v1/cache/namespaces/counters/entries";

    async setup() {
      // SDK 0.5.19 reads rule bindings from environment variables, while
      // Attune 0.11.2 sends config and initial rule bindings once on stdin.
      const { config, triggers } = await readBootstrap();
      this.interval = Number(config.default_interval_seconds ?? 1) * 1000;
      for (const trigger of triggers) {
        await this._handleRuleMessage({
          event_type: "rule.created",
          rule_id: trigger.id,
          rule_ref: trigger.ref,
          trigger_ref: trigger.trigger_ref,
          trigger_params: trigger.config,
        });
      }
    }

    async post(path, body) {
      const response = await fetch(new URL(path, this.context.apiUrl), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.context.getApiToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      const payload = await response.json();
      if (response.ok || response.status === 409) return payload;
      throw new Error(`POST ${path} failed with HTTP ${response.status}`);
    }

    async poll(rule) {
      const owner = { owner_type: "sensor", owner_ref: this.context.sensorRef };
      const lookup = await this.post(`${this.cachePath}/lookup-many`, {
        ...owner, external_ids: [rule.ruleRef],
      });
      if (!lookup.data && lookup.code !== "cache_not_populated") {
        throw new Error(`Counter lookup failed: ${lookup.code}`);
      }
      const revision = lookup.data?.revision ?? 0;
      const counter = (lookup.data?.items[0]?.value.counter ?? 0) + 1;
      const update = await this.post(`${this.cachePath}/apply`, {
        ...owner,
        request_id: randomUUID(),
        expected_revision: revision,
        entries: [{ external_id: rule.ruleRef, value: { counter } }],
      });
      if (update.code === "cache_precondition_failed") {
        // Another active rule advanced the namespace. The next tick reads again.
        return;
      }
      if (!update.data) throw new Error(`Counter update failed: ${update.code}`);

      const event = await this.post("/api/v1/events", {
        trigger_ref: rule.triggerRef,
        trigger_instance_id: `rule_${rule.ruleId}`,
        payload: {
          counter,
          rule_ref: rule.ruleRef,
          sensor_ref: this.context.sensorRef,
          fired_at: new Date().toISOString(),
        },
      });
      if (!event.data) throw new Error(`Counter event failed: ${event.code}`);
    }
  }

  await runSensor(CounterSensor);
}

main().catch((error) => {
  console.error("Counter sensor failed to start:", error.message);
  process.exitCode = 1;
});
