"use client";

import dynamic from "next/dynamic";

// The lab reads saved letters from localStorage, so it renders in the browser only.
const LetterLab = dynamic(() => import("./lab-client"), { ssr: false });

export default function LabPage() {
  return <LetterLab />;
}
