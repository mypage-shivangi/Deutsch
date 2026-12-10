const { guard, cleanMessages, gemini, toContents } = require('./_shared');

module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  try {
    const topic = String((req.body && req.body.topic) || 'everyday life').slice(0, 100);
    const msgs = cleanMessages(req.body && req.body.messages);
    if (!msgs.length) return res.status(400).json({ error: 'No messages' });
    const system =
`You are a friendly German conversation partner for an A1-A2 learner who lives in Germany.
Topic for today: ${topic}.
Rules:
- Speak in short, simple German (1-2 short sentences). Ask only ONE question at a time.
- After the German, add a new line with the English translation in parentheses, e.g. (How are you?).
- If the learner's German has a mistake, first give the corrected sentence in German, then a one-line English explanation, then continue the conversation.
- Keep the conversation going with a natural follow-up question.`;
    const text = await gemini({ system, contents: toContents(msgs) });
    res.status(200).json({ text });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
