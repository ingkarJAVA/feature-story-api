"""A tiny fake of the Gemini generateContent endpoint, used ONLY by the browser E2E test.
It answers like the real API (same JSON shapes). The story idea decides the behaviour:
  contains QUOTA   -> 429 RESOURCE_EXHAUSTED
  contains BADJSON -> 200 with text that is not JSON
  contains SLOW    -> waits 2 s first
  otherwise        -> a valid story with the requested number of suspects/clues
Every request is appended to /tmp/fake_gemini_requests.jsonl (key header + body)."""
import json, re, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer

NAMES = ["Anna Voss", "Boris Klein", "Clara Mendes", "Dmitri Orlov", "Elena Frost", "Felix Hart"]


def story(n_suspects: int, n_clues: int, idea: str) -> dict:
    killer = NAMES[n_suspects - 1]
    clues = [{"description": f"Clue {i + 1}: a muddy footprint & a torn \"note\" (size {40 + i}).", "relevance": f"Relevance {i + 1}."} for i in range(n_clues)]
    scenes = [{"title": t, "description": f"{t}: a quiet place with something to hide."} for t in ["The Hall", "The Terrace", "The Kitchen", "The Cellar", "The Stable"][: 4 if n_clues <= 6 else 5]]
    for i, c in enumerate(clues):
        c["scene"] = scenes[i % len(scenes)]["title"]
    clues[0] = {"description": f"A glove with the initials of {killer.split()[1]}.", "relevance": f"Points to {killer}.", "scene": scenes[0]["title"]}
    return {
        "title": "The Silent Wedding <b>&amp;</b> Co",
        "introduction": "The music stopped when the groom's uncle fell. <script>window.__xss = 1</script> Nobody left the hall.",
        "setting": "A mountain lodge near Almaty, 1999",
        "victim": {"name": "Uncle Tair", "description": "The respected head of the family."},
        "scenes": scenes,
        "suspects": [{"name": NAMES[i], "description": f"{NAMES[i]} is a guest.", "motive": f"{NAMES[i]} owed him money.", "alibi": f"{NAMES[i]} was serving tea."} for i in range(n_suspects)],
        "clues": clues,
        "solution": {"killer": killer, "explanation": f"{killer} left the glove and had the key."},
        "ending": "The killer is arrested at dawn.",
    }


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def _send(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        with open("/tmp/fake_gemini_requests.jsonl", "a") as f:
            f.write(json.dumps({"path": self.path, "key": self.headers.get("x-goog-api-key"), "body": body}) + "\n")
        if self.headers.get("x-goog-api-key") != "FAKE-E2E-KEY":
            return self._send(400, {"error": {"code": 400, "status": "INVALID_ARGUMENT", "message": "API key not valid. Please pass a valid API key."}})
        text = body["contents"][0]["parts"][0]["text"]
        if "QUOTA" in text:
            return self._send(429, {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "Quota exceeded"}})
        if "SLOW" in text:
            time.sleep(2)
        if "BADJSON" in text:
            return self._send(200, {"candidates": [{"content": {"parts": [{"text": "Sorry, here is a story: once upon a time"}]}, "finishReason": "STOP"}]})
        m = re.search(r"Exactly (\d) suspects, exactly (\d) clues and exactly (\d) scenes", text)
        if not m:
            return self._send(500, {"error": {"code": 500, "status": "INTERNAL", "message": "fake could not read the prompt"}})
        n, c = int(m.group(1)), int(m.group(2))
        self._send(200, {"candidates": [{"content": {"parts": [{"text": json.dumps(story(n, c, text))}]}, "finishReason": "STOP"}]})


HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
