"""Exercise recall translations without sending transcript data externally."""
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

with patch.dict(os.environ, {"CLERK_JWKS_URL": "https://example.invalid/jwks"}):
    import chat_stream


class RecallTranslationTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(chat_stream.app)
        self.addCleanup(self.client.close)
        overrides = patch.dict(
            chat_stream.app.dependency_overrides,
            {chat_stream.verify_jwt: lambda: "learner"},
        )
        overrides.start()
        self.addCleanup(overrides.stop)
        model = patch.object(chat_stream, "openai_client")
        self.generate = model.start().chat.completions.create
        self.addCleanup(model.stop)
        self.choice = self.generate.return_value.choices[0]
        self.choice.finish_reason = "stop"
        self.body = {"text": "Nos quedamos en casa porque llovía.", "language": "fr"}

    def post(self, **fields):
        return self.client.post("/recall-translation", json={**self.body, **fields})

    def test_auth_required(self):
        del chat_stream.app.dependency_overrides[chat_stream.verify_jwt]
        self.assertEqual(self.post().status_code, 401)
        self.generate.assert_not_called()

    def test_translates_the_whole_segment_in_the_requested_language(self):
        translation = "Nous sommes restés à la maison parce qu’il pleuvait."
        self.choice.message.content = translation
        self.assertEqual(self.post().json(), {"translation": translation})
        messages = self.generate.call_args.kwargs["messages"]
        self.assertIn("French", messages[0]["content"])
        self.assertEqual(messages[-1], {"role": "user", "content": self.body["text"]})

    def test_translates_questions_without_answering_them(self):
        self.choice.message.content = "Where do you live?"
        response = self.post(text="¿Dónde vives?", language="en")
        self.assertEqual(response.json(), {"translation": "Where do you live?"})
        self.assertIn("English", self.generate.call_args.kwargs["messages"][0]["content"])

    def test_rejects_invalid_input(self):
        for fields in ({"text": "  "}, {"text": "x" * 4001}, {"language": "invalid"}):
            self.assertIn(self.post(**fields).status_code, (400, 422))
        self.generate.assert_not_called()

    def test_empty_or_incomplete_translation(self):
        for output, reason in (("", "stop"), (None, "stop"), ("Nous", "length")):
            self.choice.message.content = output
            self.choice.finish_reason = reason
            self.assertEqual(self.post().status_code, 502)

    def test_provider_errors_are_not_returned_to_the_client(self):
        self.generate.side_effect = RuntimeError("provider details")
        response = self.post()
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("provider details", response.text)
