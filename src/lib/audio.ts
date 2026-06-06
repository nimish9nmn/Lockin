export function mimeFromName(name: string | null | undefined): string {
  if (!name) return "audio/mpeg";
  const ext = name.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "wav": return "audio/wav";
    case "ogg": return "audio/ogg";
    case "m4a": return "audio/mp4";
    case "aac": return "audio/aac";
    case "flac": return "audio/flac";
    case "webm": return "audio/webm";
    case "mp3": return "audio/mpeg";
    default: return "audio/mpeg";
  }
}
