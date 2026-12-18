(() => {
  const I = (icon, label) => ({ icon, label });
  const V = {
    diagram: (center, items) => ({ kind: "diagram", center, items }),
    compare: (left, right, shared = []) => ({ kind: "compare", left, right, shared }),
    flow: (steps) => ({ kind: "flow", steps }),
    table: (columns, rows) => ({ kind: "table", columns, rows }),
  };
  const concept = (title, prompt, facts, think, visual, extra = {}) => ({
    type: "concept",
    title,
    prompt,
    facts,
    think,
    visual,
    ...extra,
  });
  const P = (id, icon, label, caption, correct = false) => ({
    id,
    icon,
    label,
    caption,
    ...(correct ? { correct: true } : {}),
  });
  window.SciData = { I, V, concept, P };
})();
