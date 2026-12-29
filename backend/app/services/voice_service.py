import asyncio
import hashlib
from pathlib import Path
import av
import edge_tts

# PyAV 19+ Cython builtin removed `metadata_errors` (do not call inspect.signature on av.open)
if not getattr(av.open, "_sadaform_patched", False):
    _orig_av_open = av.open

    def _compat_av_open(*args, **kwargs):
        kwargs.pop("metadata_errors", None)
        return _orig_av_open(*args, **kwargs)

    _compat_av_open._sadaform_patched = True
    av.open = _compat_av_open

from faster_whisper import WhisperModel

MEDIA_DIR = Path("media")
TTS_DIR = MEDIA_DIR / "tts"
UPLOADS_DIR = MEDIA_DIR / "uploads"
TTS_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

_whisper_model = WhisperModel("base", device="cpu", compute_type="int8")
URDU_VOICE = "ur-PK-AsadNeural"

COMMON_URDU_TO_EN = {
    "اویس": "Owais",
    "خان": "Khan",
    "علی": "Ali",
    "رضا": "Raza",
    "محمد": "Muhammad",
    "احمد": "Ahmed",
    "ریحان": "Rehan",
    "عفنان": "Afnan",
    "سراج": "Siraj",
    "کراچی": "Karachi",
    "لاہور": "Lahore",
    "اسلام": "Islam",
    "آباد": "Abad",
    "پشاور": "Peshawar",
    "کوئٹہ": "Quetta",
    "ملتان": "Multan",
    "شناختی": "Identity",
    "کارڈ": "Card",
    "داخلہ": "Admission",
    "تصدیق": "Verification",
}

URDU_CHAR_MAP = {
    "ا": "a", "آ": "a", "ب": "b", "پ": "p", "ت": "t", "ٹ": "t", "ث": "s",
    "ج": "j", "چ": "ch", "ح": "h", "خ": "kh", "د": "d", "ڈ": "d", "ذ": "z",
    "ر": "r", "ڑ": "r", "ز": "z", "ژ": "zh", "س": "s", "ش": "sh", "ص": "s",
    "ض": "z", "ط": "t", "ظ": "z", "ع": "a", "غ": "gh", "ف": "f", "ق": "q",
    "ک": "k", "گ": "g", "ل": "l", "م": "m", "ن": "n", "ں": "n", "و": "o",
    "ہ": "h", "ھ": "h", "ء": "", "ی": "i", "ے": "e",
}


def urdu_script_to_english(text: str) -> str:
    """Converts Urdu-script speech transcripts into title-cased English text."""
    if not text:
        return ""
    if all(ord(ch) < 128 for ch in text):
        return " ".join(text.split())

    converted_words = []
    for raw_word in text.split():
        cleaned = raw_word.strip("۔،؟!\"'")
        if cleaned in COMMON_URDU_TO_EN:
            converted_words.append(COMMON_URDU_TO_EN[cleaned])
        else:
            latin = "".join(URDU_CHAR_MAP.get(ch, ch) for ch in cleaned)
            converted_words.append(latin.capitalize())
    return " ".join(converted_words)


def transcribe_urdu_audio(audio_file_path: str) -> str:
    """Transcribes 16kHz WAV/WebM audio with relaxed speech thresholds and Urdu/English fallback."""
    try:
        prompt_hint = (
            "Owais Khan, Ali Raza, Muhammad Rehan, Karachi, Lahore, Islamabad, "
            "03001234567, 42101-1234567-1, اویس خان، علی رضا، کراچی"
        )
        segments, _ = _whisper_model.transcribe(
            audio_file_path,
            language="ur",
            beam_size=5,
            vad_filter=False,
            no_speech_threshold=0.95,
            log_prob_threshold=-2.0,
            condition_on_previous_text=False,
            initial_prompt=prompt_hint,
        )
        transcript = " ".join(seg.text.strip() for seg in segments).strip()

        if not transcript:
            segments_auto, _ = _whisper_model.transcribe(
                audio_file_path,
                beam_size=5,
                vad_filter=False,
                no_speech_threshold=0.95,
                log_prob_threshold=-2.0,
                condition_on_previous_text=False,
                initial_prompt=prompt_hint,
            )
            transcript = " ".join(seg.text.strip() for seg in segments_auto).strip()

        print(f"[Whisper STT] File={audio_file_path} -> Transcript='{transcript}'")
        return transcript
    except Exception as exc:
        print(f"[Whisper STT Error] {exc}")
        return ""


async def synthesize_urdu_tts(text_ur: str) -> str:
    TTS_DIR.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(text_ur.encode("utf-8")).hexdigest()[:16]
    output_path = TTS_DIR / f"prompt_{digest}.mp3"
    if not output_path.exists():
        try:
            communicate = edge_tts.Communicate(text_ur, URDU_VOICE)
            await asyncio.wait_for(communicate.save(str(output_path)), timeout=15)
        except Exception as exc:
            print(f"[Edge-TTS Error] {exc}")
            if output_path.exists():
                output_path.unlink()
            return ""
    return f"/media/tts/{output_path.name}"
