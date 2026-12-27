import { useEffect, useRef, useState } from "react";
import { Alert } from "@tracht-digital-labs/tds-shared/alert";
import { FileDropZone } from "@tracht-digital-labs/tds-shared/dropzone";
import { readContainer } from "./image-check/containers";
import { errorLevels } from "./image-check/errorLevels";
import { readExif } from "./image-check/exif";
import { findTraces, verdictOf, type Finding } from "./image-check/findings";
import { STRINGS, describe, type CheckStrings, type Lang } from "./image-check/strings";

interface Checked {
  file: File;
  url: string;
  findings: Finding[];
  isJpeg: boolean;
  orientation: number;
}

/** Everything a phone may offer; what cannot be read gets an explanation instead of silence. */
const ACCEPT = "image/*,.heic,.heif";

function Findings({ findings, t }: { findings: Finding[]; t: CheckStrings }) {
  return (
    <ul className="space-y-3" aria-label={t.details}>
      {findings.map((finding) => {
        const { title, text } = describe(finding, t);
        return (
          <li key={finding.id + finding.values.join()} className="tds-card p-4">
            <p className={finding.level === "info" ? "text-sm" : "font-semibold"}>{title}</p>
            <p className="text-sm break-words">{text}</p>
            <p className="mt-1 text-xs opacity-70">
              {t.foundIn}: {finding.sources.map((source) => t.sources[source]).join(", ")}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

type LevelsState = { step: "idle" | "busy" | "failed" } | { step: "done"; url: string };

/** Mounted per picture (by key), so a new picture starts without the old result. */
function ErrorLevels({ checked, t }: { checked: Checked; t: CheckStrings }) {
  const [state, setState] = useState<LevelsState>({ step: "idle" });
  const mounted = useRef(true);
  const url = state.step === "done" ? state.url : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const start = async () => {
    setState({ step: "busy" });
    try {
      const picture = await errorLevels(checked.file, checked.orientation);
      if (mounted.current) setState({ step: "done", url: URL.createObjectURL(picture) });
    } catch {
      if (mounted.current) setState({ step: "failed" });
    }
  };

  return (
    <section className="space-y-3" aria-label={t.levelsHeading}>
      <h3 className="text-lg font-semibold">{t.levelsHeading}</h3>
      <p className="text-sm">{t.levelsIntro}</p>
      {url ? (
        <>
          <img src={url} alt={t.levelsAlt(checked.file.name)} className="tds-appear max-w-full" />
          <p className="text-sm">{t.levelsReading}</p>
        </>
      ) : (
        <button type="button" className="btn btn-ghost" onClick={() => void start()} disabled={state.step === "busy"}>
          {state.step === "busy" ? t.levelsBusy : t.levelsStart}
        </button>
      )}
      {state.step === "failed" && <Alert>{t.levelsFailed}</Alert>}
    </section>
  );
}

interface Props {
  lang?: Lang;
}

/**
 * Shows what a picture's file says about AI and editing. It repeats what is
 * recorded and never judges a picture as genuine: see `findings.ts`.
 */
export default function ImageCheck({ lang = "de" }: Props) {
  const t = STRINGS[lang];
  const [checked, setChecked] = useState<Checked | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const url = checked?.url;

  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const check = async (file: File) => {
    setReading(true);
    setChecked(null);
    setProblem(null);
    try {
      const raw = await readContainer(new Uint8Array(await file.arrayBuffer()));
      if (!raw) {
        setProblem(t.unsupported);
        return;
      }
      setChecked({
        file,
        url: URL.createObjectURL(file),
        findings: findTraces(raw),
        isJpeg: raw.format === "jpeg",
        orientation: (raw.exif && readExif(raw.exif)?.orientation) ?? 1,
      });
    } catch {
      setProblem(t.unreadable);
    } finally {
      setReading(false);
    }
  };

  const reject = () => {
    setChecked(null);
    setProblem(t.unsupported);
  };

  const verdict = checked && verdictOf(checked.findings);
  return (
    <div className="image-check space-y-5">
      <FileDropZone
        label={t.choose}
        hint={reading ? t.reading : t.dropHint}
        activeLabel={t.dropActive}
        accept={ACCEPT}
        disabled={reading}
        onFiles={([file]) => file && void check(file)}
        onReject={reject}
      />
      <Alert>{problem}</Alert>

      {checked && verdict && (
        <section key={checked.url} className="tds-appear space-y-5" aria-label={t.resultHeading}>
          <h3 className="text-lg font-semibold">{t.resultHeading}</h3>
          <Alert tone={verdict === "ai" || verdict === "edited" ? "warning" : "info"}>{t.verdict[verdict]}</Alert>
          <p className="text-sm">{t.limits}</p>
          <div className="grid gap-5 md:grid-cols-2">
            <img src={checked.url} alt={t.previewAlt(checked.file.name)} className="max-w-full" />
            <Findings findings={checked.findings} t={t} />
          </div>
          {checked.isJpeg && <ErrorLevels checked={checked} t={t} />}
        </section>
      )}
      <p className="text-xs opacity-70">{t.note}</p>
    </div>
  );
}
