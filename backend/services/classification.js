// The reporter's selection is a hint, never evidence of a model result.
function classify(data) {
  if (typeof data?.fire_detected !== "boolean" ||
      typeof data?.accident_detected !== "boolean" ||
      !Number.isFinite(data.confidence) || data.confidence < 0 || data.confidence > 1) {
    throw new Error("Invalid classification response");
  }
  const event_type = data.fire_detected ? "FIRE" : data.accident_detected ? "ACCIDENT" : "NONE";
  return { event_type, confidence: data.confidence };
}
module.exports = classify;
