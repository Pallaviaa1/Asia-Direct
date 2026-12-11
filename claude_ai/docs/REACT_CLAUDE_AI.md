# React Integration Guide — Claude AI, Pricing, Cost Comparison & Predictive Analytics

Since your React app already integrates the original `/api/ai-chat/*` assistant, this guide covers **only the new changes** to switch to `/api/claude-ai/*` and enable streaming, pricing/cost comparison, and predictive analytics.

---

## 1. Base Path Switch (`/api/ai-chat/*` → `/api/claude-ai/*`)

All existing chat endpoints keep the exact same request/response format under `/api/claude-ai/*`:

- `GET /api/claude-ai/status` — returns `claude: { configured, available, model }`, `mode: "claude-primary"`, and `tools`.
- `GET /api/claude-ai/context?user_id=1` — for Admin/Staff, `topics` includes 5 new shortcut chips:
  - `sea_pricing`
  - `air_pricing`
  - `freight_margin`
  - `transit_predict`
  - `quote_recommend`
- `GET /api/claude-ai/history?user_id=1&session_id=...`
- `POST /api/claude-ai/new-session` (`{ "user_id": 1 }`)
- `POST /api/claude-ai/message` (`{ "user_id": 1, "message": "...", "session_id": "..." }` — non-streaming JSON)

---

## 2. Word-by-Word SSE Streaming (`POST /api/claude-ai/message/stream`)

Use `fetch` + `res.body.getReader()` instead of `/message` for live word-by-word streaming.

### Request Body
```json
{
  "user_id": 1,
  "message": "Compare quote vs cost for F-20261106005",
  "session_id": "user-1"
}
```

### SSE Events
- `event: status` → `{ "text": "Reading database & live rates…" }`
- `event: token` → `{ "text": "..." }` *(append chunk to live assistant bubble)*
- `event: done` → `{ "success": true, "reply": "...", "data": { ... }, "sessionId": "...", "provider": "claude" }`
- `event: error` → `{ "message": "..." }`

### React Stream Helper
```js
export async function sendClaudeStream({ userId, message, sessionId, onStatus, onToken, onDone, onError }) {
  const res = await fetch('/api/claude-ai/message/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: Number(userId),
      message,
      session_id: sessionId,
    }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const blocks = buf.split('\n\n');
    buf = blocks.pop() || '';

    for (const block of blocks) {
      let event = 'message';
      let dataStr = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const payload = JSON.parse(dataStr);
      if (event === 'status') onStatus?.(payload.text);
      else if (event === 'token') onToken?.(payload.text);
      else if (event === 'done') onDone?.(payload);
      else if (event === 'error') onError?.(payload.message);
    }
  }
}
```

### Markdown & Card Rendering Notes
- Render `reply` with `react-markdown` + `remark-gfm` so `**bold**` and `| tables |` render cleanly (not plain text).
- Wrap Markdown `<table>` elements in `<div style={{ overflowX: 'auto', maxWidth: '100%' }}>` so 4-column comparison tables scroll horizontally without clipping.
- On `event: done`, if `payload.data` contains structured entity fields (`freightOrder`, `order`, `warehouse`, `invoice`, etc.), render your existing rich cards as before.

---

## 3. Direct JSON Endpoints (For Quotes / Analytics Screens)

### A. Pricing & Cost Comparison (`POST /api/claude-ai/pricing-compare`)
```json
{
  "user_id": 1,
  "freight_number": "F-20261106005",
  "target_currency": "ZAR",
  "with_ai_summary": true
}
```
*(Or pass `{ "user_id": 1, "origin": "China", "destination": "South Africa", "freight_mode": "Sea", "cbm": 10, "target_currency": "ZAR" }`.)*

- Returns `{ success, provider, ai_summary, data }`.
- **Role Security:** Automatically strips `cost_in_target`, `supplier_or_cost_raw`, `estimated_margin`, and `estimated_margin_pct` when `user_id` is a Customer.

### B. Transit Prediction & Quote Recommender (`POST /api/claude-ai/predict`)
```json
{
  "origin": "China",
  "destination": "South Africa",
  "freight_mode": "Sea",
  "cbm": 10,
  "target_currency": "ZAR"
}
```
- Returns `data.transit` (`expected_transit_days`, `min_transit_days`, `max_transit_days`, `delay_risk_level`) and `data.quote_recommendation` (`size_tier`, `recommended_unit_rate`, `recommended_all_in_quote`, `external_freight_only_benchmark`).

### C. Save Custom Market Benchmark (`POST /api/claude-ai/benchmarks` — Admin / Staff only)
```json
{
  "user_id": 1,
  "origin": "China",
  "destination": "South Africa",
  "freight_mode": "Sea",
  "min_rate_usd": 100,
  "mid_rate_usd": 150,
  "max_rate_usd": 210,
  "fuel_surcharge_pct": 12,
  "extra_buffer_pct": 8
}
```
