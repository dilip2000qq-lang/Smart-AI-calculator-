import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Scale,
  Search,
  X,
} from 'lucide-react';
import {
  LICENSE_TEXTS,
  LicenseId,
  OPEN_SOURCE_PACKAGES,
  OpenSourcePackageNotice,
} from '../lib/openSourceLicenses';

interface OpenSourceSoftwarePageProps {
  onBackToCalculator: () => void;
}

type GroupFilter = 'all' | 'runtime' | 'development';
type LicenseFilter = 'all' | LicenseId;

const LICENSE_ORDER: LicenseId[] = ['MIT', 'Apache-2.0', 'ISC', 'BSD-2-Clause'];

function PackageCard({
  pkg,
  isExpanded,
  onToggleExpand,
}: {
  pkg: OpenSourcePackageNotice;
  isExpanded: boolean;
  onToggleExpand: () => void;
}) {
  const licenseInfo = LICENSE_TEXTS[pkg.license];

  return (
    <article className="bg-white dark:bg-[#0B0F18] border border-slate-200 dark:border-slate-800 rounded-lg p-4 sm:p-5 flex flex-col justify-between gap-4">
      <div className="space-y-3">
        {/* Card Header: Library Name & License */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white break-words">
              {pkg.name}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>Version {pkg.installedVersion}</span>
              <span aria-hidden="true">·</span>
              <span>{pkg.group === 'runtime' ? 'Application Library' : 'Build Tool'}</span>
            </div>
          </div>

          <span className="text-xs font-semibold text-cyan-700 dark:text-cyan-300 text-right shrink-0">
            {pkg.licenseName}
          </span>
        </div>

        {/* Purpose Description */}
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {pkg.purpose}
        </p>
      </div>

      {/* Attribution & Actions */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-3">
        <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed break-words">
          {pkg.copyright}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] hover:border-cyan-500/50 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <span>{isExpanded ? 'Hide License Terms' : 'View License Terms'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {pkg.homepage && (
            <a
              href={pkg.homepage}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Visit ${pkg.name} website`}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] text-xs font-medium text-cyan-700 dark:text-cyan-300 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Project Website</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {isExpanded && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] rounded-md p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              {licenseInfo.title}
            </div>
            <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {licenseInfo.paragraphs.map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export function OpenSourceSoftwarePage({
  onBackToCalculator,
}: OpenSourceSoftwarePageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('all');
  const [licenseFilter, setLicenseFilter] = useState<LicenseFilter>('all');
  const [expandedPackage, setExpandedPackage] = useState<string | null>(null);
  const [expandedLicenseText, setExpandedLicenseText] = useState<LicenseId | null>(null);

  const counts = useMemo(() => {
    const runtime = OPEN_SOURCE_PACKAGES.filter((p) => p.group === 'runtime').length;
    const development = OPEN_SOURCE_PACKAGES.filter((p) => p.group === 'development').length;
    const byLicense: Record<LicenseId, number> = {
      MIT: 0,
      'Apache-2.0': 0,
      ISC: 0,
      'BSD-2-Clause': 0,
    };
    for (const pkg of OPEN_SOURCE_PACKAGES) {
      byLicense[pkg.license] += 1;
    }
    return {
      total: OPEN_SOURCE_PACKAGES.length,
      runtime,
      development,
      byLicense,
    };
  }, []);

  const filteredPackages = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return OPEN_SOURCE_PACKAGES.filter((pkg) => {
      if (groupFilter !== 'all' && pkg.group !== groupFilter) return false;
      if (licenseFilter !== 'all' && pkg.license !== licenseFilter) return false;
      if (!query) return true;
      return (
        pkg.name.toLowerCase().includes(query) ||
        pkg.licenseName.toLowerCase().includes(query) ||
        pkg.license.toLowerCase().includes(query) ||
        pkg.copyright.toLowerCase().includes(query) ||
        pkg.purpose.toLowerCase().includes(query)
      );
    });
  }, [searchQuery, groupFilter, licenseFilter]);

  const runtimePackages = useMemo(
    () => filteredPackages.filter((pkg) => pkg.group === 'runtime'),
    [filteredPackages]
  );

  const developmentPackages = useMemo(
    () => filteredPackages.filter((pkg) => pkg.group === 'development'),
    [filteredPackages]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' || groupFilter !== 'all' || licenseFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setGroupFilter('all');
    setLicenseFilter('all');
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Page Introduction Card */}
      <section className="bg-white dark:bg-[#0B0F18] border border-slate-200 dark:border-slate-800 rounded-lg p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-cyan-700 dark:text-cyan-300">
              <Scale className="w-4 h-4 shrink-0" />
              <span className="text-xs font-medium tracking-wide">
                Third-Party Acknowledgments
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Open Source Software
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              Axiom Lab is built with the open-source libraries listed below. Every library name,
              installed version, and license has been verified directly from the project&apos;s
              installed dependencies and official license notices.
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToCalculator}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md bg-cyan-600 hover:bg-cyan-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 self-start"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back to Calculator</span>
          </button>
        </div>

        {/* Summary Overview */}
        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Verified Libraries</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {counts.total}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Application Libraries</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {counts.runtime}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Build &amp; Support Tools</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {counts.development}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Verified License Types</div>
            <div className="mt-1 text-sm sm:text-base font-semibold text-cyan-700 dark:text-cyan-300">
              MIT, Apache 2.0, ISC, BSD 2-Clause
            </div>
          </div>
        </div>
      </section>

      {/* Search & Category Filter */}
      <section
        aria-label="Search and filter open source libraries"
        className="bg-white dark:bg-[#0B0F18] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
      >
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by library name, purpose, or license..."
              aria-label="Search open source software libraries"
              className="w-full min-h-[44px] pl-9 pr-9 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#07090E]"
            role="group"
            aria-label="Library category filter"
          >
            {(
              [
                ['all', `All (${counts.total})`],
                ['runtime', `Application (${counts.runtime})`],
                ['development', `Build Tools (${counts.development})`],
              ] as Array<[GroupFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setGroupFilter(id)}
                className={`px-3 py-1.5 min-h-[36px] rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  groupFilter === id
                    ? 'bg-white dark:bg-[#0B0F18] text-cyan-700 dark:text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* License Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="License filter">
            <button
              type="button"
              onClick={() => setLicenseFilter('all')}
              className={`px-2.5 py-1.5 min-h-[36px] rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                licenseFilter === 'all'
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              All Licenses
            </button>
            {LICENSE_ORDER.map((lic) => (
              <button
                key={lic}
                type="button"
                onClick={() => setLicenseFilter(lic)}
                className={`px-2.5 py-1.5 min-h-[36px] rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  licenseFilter === lic
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {LICENSE_TEXTS[lic].title} ({counts.byLicense[lic]})
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Showing {filteredPackages.length} of {counts.total} libraries
          </div>
        </div>
      </section>

      {/* Clean Library Cards */}
      {filteredPackages.length === 0 ? (
        <section className="bg-white dark:bg-[#0B0F18] border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No open-source libraries matched your current search or filter criteria.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center justify-center px-4 py-2 min-h-[44px] rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07090E] hover:border-cyan-500/50 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-6">
          {runtimePackages.length > 0 && (
            <section aria-labelledby="runtime-libraries-heading" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2
                    id="runtime-libraries-heading"
                    className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white"
                  >
                    Application Libraries
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                    Core software components used to run calculations, graphing, icons, and voice support.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {runtimePackages.length} libraries
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {runtimePackages.map((pkg) => (
                  <PackageCard
                    key={pkg.name}
                    pkg={pkg}
                    isExpanded={expandedPackage === pkg.name}
                    onToggleExpand={() =>
                      setExpandedPackage((prev) => (prev === pkg.name ? null : pkg.name))
                    }
                  />
                ))}
              </div>
            </section>
          )}

          {developmentPackages.length > 0 && (
            <section aria-labelledby="build-tools-heading" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2
                    id="build-tools-heading"
                    className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white"
                  >
                    Build &amp; Supporting Tools
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                    Tools used to verify, style, and package the application safely.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {developmentPackages.length} tools
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {developmentPackages.map((pkg) => (
                  <PackageCard
                    key={pkg.name}
                    pkg={pkg}
                    isExpanded={expandedPackage === pkg.name}
                    onToggleExpand={() =>
                      setExpandedPackage((prev) => (prev === pkg.name ? null : pkg.name))
                    }
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Standard License Reference Texts */}
      <section
        aria-labelledby="standard-licenses-heading"
        className="bg-white dark:bg-[#0B0F18] border border-slate-200 dark:border-slate-800 rounded-lg p-4 sm:p-6 space-y-3"
      >
        <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="standard-licenses-heading"
            className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white"
          >
            Standard License Terms
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Full readable license text for each open-source license used in this project.
          </p>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {LICENSE_ORDER.map((licId) => {
            const open = expandedLicenseText === licId;
            const info = LICENSE_TEXTS[licId];
            return (
              <div key={licId} className="py-3 first:pt-1 last:pb-1">
                <button
                  type="button"
                  onClick={() => setExpandedLicenseText((prev) => (prev === licId ? null : licId))}
                  aria-expanded={open}
                  className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {info.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {info.summary}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 dark:text-cyan-300 shrink-0">
                    <span>{open ? 'Hide' : 'Read'}</span>
                    {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </span>
                </button>
                {open && (
                  <div className="mt-2.5 p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {info.paragraphs.map((paragraph, idx) => (
                      <p key={idx}>{paragraph}</p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Axiom Lab — Scientific Voice Calculator
          </span>
          <button
            type="button"
            onClick={onBackToCalculator}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07090E] hover:border-cyan-500/50 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:text-cyan-700 dark:hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back to Calculator</span>
          </button>
        </div>
      </section>
    </div>
  );
}
