'use client';

import React from 'react';

interface LogoProps {
  className?: string;
  showText?: boolean;
  maxHeight?: string;
}

export default function Logo({
  className = 'h-10 w-10',
  showText = true,
  maxHeight = '220px',
}: LogoProps) {
  if (showText) {
    return (
      <div className="flex items-center justify-center">
        <img
          src="/logo-torres-silva.jpg"
          alt="Torres & Silva — Advogados Associados"
          className="max-w-full h-auto object-contain rounded-xl border border-[#b8975a]/25 shadow-lg"
          style={{ maxHeight }}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center shrink-0">
      <img
        src="/logo-ts-shield.png"
        alt="Torres & Silva"
        className={`${className} object-cover rounded-lg border border-[#b8975a]/30 shadow-sm`}
      />
    </div>
  );
}
