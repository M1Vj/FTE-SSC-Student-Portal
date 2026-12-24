"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PassReceipt } from "@/domain/event-pass";
import type { AttendanceSession } from "@/domain/event-attendance";
import { formatSessionWindow } from "./format";
import { MyAttendance } from "./my-attendance";

type PassCardProps = {
  receipt: PassReceipt;
  code?: string;
  sessions?: AttendanceSession[];
  renderActions?: (image: string, print: () => void) => ReactNode;
};

export function PassCard(props: PassCardProps) {
  return <CurrentPass key={props.receipt.token} {...props} />;
}

function CurrentPass({ receipt, code, sessions = [], renderActions }: PassCardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    heading.current?.focus();
  }, [receipt.token]);
  useEffect(() => {
    let live = true;
    import("qrcode-generator")
      .then(({ default: qrcode }) => {
        if (!live || !canvas.current) return;
        const qr = qrcode(0, "M");
        qr.addData(receipt.token, "Byte");
        qr.make();
        const modules = qr.getModuleCount();
        const scale = 8;
        const node = canvas.current;
        node.width = node.height = (modules + 8) * scale;
        const ctx = node.getContext("2d");
        if (!ctx) throw new Error("Could not render QR. Ask an officer at the desk.");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, node.width, node.height);
        ctx.fillStyle = "#000";
        for (let y = 0; y < modules; y++)
          for (let x = 0; x < modules; x++)
            if (qr.isDark(y, x)) ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
        const png = node.toDataURL("image/png");
        if (!/^data:image\/png;base64,.+/.test(png)) throw new Error();
        setImage(png);
      })
      .catch(() => {
        if (live)
          setError(
            "Your pass QR could not be displayed. Check your connection and reload this page. If it still does not appear, bring your physical school ID to the attendance desk.",
          );
      });
    return () => {
      live = false;
    };
  }, [receipt.token]);
  return (
    <section className="ea-pass" aria-label="Your event pass">
      <h2 ref={heading} tabIndex={-1} data-ea-heading>
        Your event pass
      </h2>
      <p role="status">
        Your pass confirms registration. Check your attendance separately for each session.
      </p>
      {image && (
        <p className="ea-hint">
          At the door: turn your screen brightness up and hold the phone flat.
        </p>
      )}
      <canvas ref={canvas} hidden={!image} role="img" aria-label="Personal event pass QR" />
      {!image && !error && <p role="status">Preparing your QR code…</p>}
      {error && <p role="alert">{error}</p>}
      <p className="ea-pass-identity">
        <strong>{receipt.student.name}</strong>
        <span className="ea-pass-id">{receipt.student.studentId}</span>
        {[receipt.student.program, receipt.student.year].filter(Boolean).join(" · ")}
      </p>
      <p>Show this pass and your physical school ID to an officer for each session.</p>
      {sessions.length > 0 && (
        <div className="ea-pass-sessions">
          <p>Session schedule (Manila time)</p>
          <ul>
            {sessions.map((s) => (
              <li key={s.id}>
                <span>{s.title}</span>
                <span>{formatSessionWindow(s.opensAt, s.closesAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="ea-pass-actions">
        {renderActions ? (
          image && renderActions(image, () => window.print())
        ) : (
          <>
            {image && (
              <a download="event-pass.png" href={image} aria-describedby="ea-pass-download-hint">
                Download pass image
              </a>
            )}
            <button
              className="ea-secondary-button"
              type="button"
              disabled={!image}
              onClick={() => window.print()}
            >
              Print
            </button>
          </>
        )}
      </div>
      {!renderActions && image && (
        <p className="ea-hint" id="ea-pass-download-hint">
          Saves a picture of your pass. Open it from your Downloads or Files to show at the
          entrance.
        </p>
      )}
      {image && (
        <p className="ea-hint">
          Keep your pass private. Download the QR image or print a copy before leaving this page.
        </p>
      )}
      {code && <MyAttendance code={code} token={receipt.token} />}
    </section>
  );
}
