const urgentPatterns = [
  /\b(kill|hurt) myself\b/i,
  /\bend my life\b/i,
  /\bsuicid(?:e|al)\b/i,
  /\bcan't go on\b/i,
  /\bاذبح نفسي\b/i,
  /\bانتحار\b/i,
  /\bأقتل نفسي\b/i,
];

export function mayBeUrgentSafetyMessage(text) {
  return urgentPatterns.some((pattern) => pattern.test(text));
}

export function localSafetyReply() {
  return {
    answer:
      "I'm really sorry you're carrying this right now. Please stop and contact a trusted person who can stay with you. If you might act soon, call local emergency services or go to the nearest emergency department now. Move away from anything you could use to hurt yourself. This app cannot safely handle an emergency, but you do not have to face the next few minutes alone.",
    source: "fixed-safety-response",
    urgent: true,
  };
}
