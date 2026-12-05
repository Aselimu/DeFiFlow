import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import "./demo.css";

export const metadata: Metadata = {
  title: "DeFiFlow · Demo video",
  description: "DeFiFlow in 2 minutes 20 seconds: no-code agentic workflows for the AVAX ecosystem.",
};

// The demo video on its own, filling the screen. This page is the link given to the judges.
export default function DemoVideo() {
  return (
    <div className="demo-full">
      <video
        src="/demo/defiflow-demo.mp4"
        poster="/demo/poster.jpg"
        controls
        playsInline
        preload="auto"
        aria-label="DeFiFlow demo video, 2 minutes 20 seconds"
      />
      <Link href="/" className="demo-back">
        <ArrowLeft size={16} />
        DeFiFlow
      </Link>
    </div>
  );
}
