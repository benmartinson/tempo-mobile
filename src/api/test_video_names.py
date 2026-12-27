"""Exercise video name extraction with no live transcripts, writes, or API calls."""
import json
import os
import unittest
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

with patch.dict(os.environ, {"CLERK_JWKS_URL": "https://example.invalid/jwks"}):
    import chat_stream
    import video_names


class VideoNamesTests(unittest.TestCase):
    def setUp(self):
        self.names = None
        self.writes = []
        self.offsets = []
        self.client = MagicMock()
        self.generate = self.client.chat.completions.create
        self.choice = self.generate.return_value.choices[0]
        self.choice.finish_reason = "stop"
        self.choice.message.content = json.dumps({
            "proper_nouns": ["María", "Ciudad de México", "MARÍA", "Ana", "Londres"]
        })
        self.rows = [
            {"text": "María vive en Ciudad de México."},
            {"text": None, "words": [{"word": "Mañana"}, {"word": "vuelve."}]},
        ]
        self.db = httpx.Client(
            base_url="https://example.invalid/rest/v1/",
            transport=httpx.MockTransport(self.respond),
        )
        self.addCleanup(self.db.close)
        video_names._empty_until.clear()

    def respond(self, request):
        params = request.url.params
        if request.url.path == "/rest/v1/video":
            self.assertEqual(params["id"], "eq.72")
            if request.method == "PATCH":
                self.assertEqual(params["proper_nouns"], "is.null" if self.names is None else "eq.{}")
                self.writes.append(json.loads(request.content))
                self.names = self.writes[-1]["proper_nouns"]
            return httpx.Response(200, json=[{"proper_nouns": self.names}])
        self.assertEqual(request.url.path, "/rest/v1/transcript_segment")
        self.assertEqual(params["video_id"], "eq.72")
        self.assertEqual(params["order"], "segment_id.asc")
        offset = int(params["offset"])
        self.offsets.append(offset)
        # Simulate a server page limit below the requested count.
        return httpx.Response(200, json=self.rows[offset:offset+1])

    def load(self):
        return video_names._load_names(self.db, 72, self.client)

    def test_auth_required_before_any_lookup(self):
        with TestClient(chat_stream.app) as app, patch.object(chat_stream, "video_names") as load:
            self.assertEqual(app.post("/videos/72/proper-nouns").status_code, 401)
            load.assert_not_called()

    def test_signed_in_endpoint_uses_database_transcript_and_returns_names(self):
        with (
            TestClient(chat_stream.app) as app,
            patch.dict(chat_stream.app.dependency_overrides, {chat_stream.verify_jwt: lambda: "learner"}),
            patch.object(chat_stream, "openai_client", self.client),
            patch.object(video_names, "SUPABASE_URL", "https://example.invalid"),
            patch.object(video_names, "SUPABASE_SERVICE_ROLE_KEY", "test"),
            patch.object(video_names.httpx, "Client", return_value=self.db),
        ):
            result = app.post("/videos/72/proper-nouns")
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json(), {"proper_nouns": ["María", "Ciudad de México"]})
            self.assertEqual(self.writes, [result.json()])

    def test_cached_names_skip_transcript_and_model(self):
        self.names = ["María"]
        self.assertEqual(self.load(), self.names)
        self.assertEqual(self.offsets, [])
        self.generate.assert_not_called()
        self.assertEqual(self.writes, [])

    def test_null_or_empty_uses_full_transcript_and_caches_verified_names(self):
        for empty in (None, []):
            with self.subTest(empty=empty):
                self.names = empty
                self.generate.reset_mock()
                self.writes.clear()
                self.offsets.clear()
                expected = ["María", "Ciudad de México"]
                self.assertEqual(self.load(), expected)
                self.assertEqual(self.load(), expected)
                self.generate.assert_called_once()
                self.assertEqual(self.offsets, [0, 1, 2])
                args = self.generate.call_args.kwargs
                self.assertEqual(args["messages"][-1]["content"],
                                 "María vive en Ciudad de México.\nMañana vuelve.")
                self.assertEqual(self.writes, [{"proper_nouns": expected}])

    def test_no_names_does_not_rerun_on_every_open(self):
        self.choice.message.content = '{"proper_nouns":[]}'
        self.assertEqual(self.load(), [])
        self.assertEqual(self.load(), [])
        self.generate.assert_called_once()
        self.assertEqual(self.writes, [{"proper_nouns": []}])

    def test_empty_transcript_does_not_call_openai(self):
        self.rows.clear()
        self.assertEqual(self.load(), [])
        self.generate.assert_not_called()
        self.assertEqual(self.writes, [])

    def test_incomplete_response_is_never_cached(self):
        self.choice.finish_reason = "length"
        with self.assertRaises(ValueError):
            self.load()
        self.assertEqual(self.writes, [])

    def test_concurrent_edit_wins(self):
        def edit(**kwargs):
            self.names = ["Manually corrected"]
            return self.generate.return_value

        self.generate.side_effect = edit
        original = self.respond
        def concurrent(request):
            if request.method == "PATCH":
                self.assertEqual(request.url.params["proper_nouns"], "is.null")
                return httpx.Response(200, json=[])
            return original(request)
        with httpx.Client(base_url=self.db.base_url, transport=httpx.MockTransport(concurrent)) as db:
            self.assertEqual(video_names._load_names(db, 72, self.client), ["Manually corrected"])
