# Node.js Example Pack for Attune

A complete example pack demonstrating Node.js actions, a stateful counter sensor with live cache state, and HTTP requests using Node.js built-in modules.

## Purpose

This pack exercises as many parts of the Attune SDLC as possible:

- **Node.js actions** with the wrapper-based execution model
- **Node.js sensor** using the Attune SDK and notifier WebSocket
- **Trigger types** with structured payload schemas
- **Rules** connecting triggers to actions with parameter mapping
- **Live cache integration** for persistent sensor state across restarts
- **Pack-managed npm dependencies** (`attune-sdk`)
- **Per-rule scoped state** — each rule subscription gets its own counter

## Components

### Actions

| Ref | Description |
|-----|-------------|
| `nodejs_example.hello` | Returns `"Hello, Node.js"` — minimal action |
| `nodejs_example.http_example` | Uses Node.js HTTP modules to GET `https://example.com` |
| `nodejs_example.read_counter` | Consumes a counter value and returns a formatted message |

### Triggers

| Ref | Description |
|-----|-------------|
| `nodejs_example.counter` | Fires periodically with an incrementing counter per rule |

### Sensors

| Ref | Description |
|-----|-------------|
| `nodejs_example.counter_sensor` | Manages per-rule counters stored in a sensor-owned live cache |

### Rules

| Ref | Description |
|-----|-------------|
| `nodejs_example.count_and_log` | Wires the counter trigger to the `read_counter` action |

## Installation

### As a Git Pack (recommended)

```bash
# Install via the Attune CLI from a git repository
attune pack install https://github.com/attune-automation/pack-nodejs-example.git

# Or via the API
curl -X POST "http://localhost:8080/api/v1/packs/install" \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"source": "git", "url": "https://github.com/attune-automation/pack-nodejs-example.git"}'
```

### Local Development (submodule)

If you're developing against the Attune repository:

```bash
cd attune

# Add as a git submodule in packs.examples/
git submodule add <your-repo-url> packs.examples/nodejs_example

# Or if you already have the directory, initialize it:
cd packs.examples/nodejs_example
git init
git remote add origin <your-repo-url>
```

### Manual / Volume Mount

Copy or symlink the pack into your Attune packs directory:

```bash
cp -r nodejs_example /opt/attune/packs/nodejs_example
# Then restart services to pick it up, or use the dev packs volume
```

## Dependencies

Declared in `package.json`:

- `attune-sdk` provides the managed sensor lifecycle and API authentication.

These are installed automatically when the pack is loaded by a Node.js worker with dependency management enabled.

## How It Works

### Counter Sensor Flow

The sensor reads initial rule bindings from stdin and receives lifecycle updates
over the notifier WebSocket. Each active rule has one entry in the sensor-owned
`counters` live cache, identified by the rule ref. The sensor saves the next
counter using the cache revision and then emits the counter event. The revision
check prevents concurrent polls from overwriting each other's state.

### Event Payload

Each emitted event has this structure:

```json
{
  "counter": 42,
  "rule_ref": "nodejs_example.count_and_log",
  "sensor_ref": "nodejs_example.counter_sensor",
  "fired_at": "2025-01-15T12:00:00.000Z"
}
```

### Rule Parameter Mapping

The included `count_and_log` rule maps trigger payload fields to action parameters:

```yaml
action_params:
  counter: "{{ event.payload.counter }}"
  rule_ref: "{{ event.payload.rule_ref }}"
```

The `read_counter` action then returns:

```json
{
  "message": "Counter value is 42 (from rule: nodejs_example.count_and_log)",
  "counter": 42,
  "rule_ref": "nodejs_example.count_and_log"
}
```

## Testing Individual Components

### Test the hello action

```bash
attune action execute nodejs_example.hello
# Output: {"message": "Hello, Node.js"}
```

### Test the HTTP action

```bash
attune action execute nodejs_example.http_example
# Output: {"status_code": 200, "url": "https://example.com", ...}
```

### Test the read_counter action directly

```bash
attune action execute nodejs_example.read_counter --param counter=99 --param rule_ref=test
# Output: {"message": "Counter value is 99 (from rule: test)", ...}
```

### Enable the rule to start the counter sensor loop

```bash
# The rule ships disabled. Enable it for the demo and disable it afterward.
attune rule enable nodejs_example.count_and_log
attune rule disable nodejs_example.count_and_log

# Monitor executions produced by the rule:
attune execution list --action nodejs_example.read_counter
```

## Configuration

The sensor supports these parameters:

| Parameter | Default | Description |
|-----------|---------|-------------|
| `default_interval_seconds` | `1` | Default tick interval per rule |

The trigger supports per-rule configuration:

| Parameter | Default | Description |
|-----------|---------|-------------|
| `interval_seconds` | `1` | Seconds between counter ticks |

## Development

```bash
# Run the release tests on Node.js 18 or later
npm test

# Run an action manually
printf '%s\n' '{"name":"Node.js"}' | node actions/hello.js
```

## License

MIT
