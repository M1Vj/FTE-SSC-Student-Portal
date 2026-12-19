"use client";

import { formatPublicDate } from "@/lib/public-format";
import { useMemo, useState } from "react";
import { OFFICIAL_RECORDS, type DocumentRecord } from "@/domain/fixture";
import { DocumentActions } from "../ui/document-actions";
import { StatusText } from "../ui/primitives";

function recordYear(record: DocumentRecord): string {
  return record.date.slice(-4);
}

export function RecordsList() {
  const [search, setSearch] = useState("");
  const [type, setType] = useState("All");
  const [year, setYear] = useState("All");
  const types = ["All", ...new Set(OFFICIAL_RECORDS.map((record) => record.type))];
  const years = ["All", ...new Set(OFFICIAL_RECORDS.map(recordYear))];
  const records = useMemo(() => {
    const query = search.trim().toLowerCase();
    return OFFICIAL_RECORDS.filter((record) => {
      const matchesSearch =
        !query || `${record.id} ${record.title} ${record.type}`.toLowerCase().includes(query);
      const matchesType = type === "All" || record.type === type;
      const matchesYear = year === "All" || recordYear(record) === year;
      return matchesSearch && matchesType && matchesYear;
    });
  }, [search, type, year]);

  return (
    <section className="section" aria-labelledby="published-records-title">
      <div className="section-heading">
        <div>
          <h2 id="published-records-title">Published records</h2>
          <p className="section-note">Search by ID or title. Filter by record type or year.</p>
        </div>
      </div>
      <div
        className="search-row records-filter-row"
        role="group"
        aria-label="Published record filters"
      >
        <input
          className="search-inp"
          aria-label="Search published records"
          placeholder="Search ID, title, or type"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="sr-only" htmlFor="records-type-filter">
          Filter published records by type
        </label>
        <select
          id="records-type-filter"
          className="filter-sel"
          value={type}
          onChange={(event) => setType(event.target.value)}
        >
          {types.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="records-year-filter">
          Filter published records by year
        </label>
        <select
          id="records-year-filter"
          className="filter-sel"
          value={year}
          onChange={(event) => setYear(event.target.value)}
        >
          {years.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      {records.length ? (
        <>
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="sr-only">Published public records</caption>
              <thead>
                <tr>
                  <th scope="col">ID</th>
                  <th scope="col">Title</th>
                  <th scope="col">Type</th>
                  <th scope="col">Date</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>{record.id}</td>
                    <td>
                      <strong>{record.title}</strong>
                    </td>
                    <td>{record.type}</td>
                    <td>{formatPublicDate(record.date)}</td>
                    <td>
                      <StatusText status={record.status} />
                    </td>
                    <td>
                      <DocumentActions
                        record={{
                          title: record.title,
                          kind: record.type.includes("Report") ? "Report" : "Document",
                          id: record.id,
                          date: record.date,
                          status: record.status,
                          filePath: record.filePath,
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div
            className="mobile-records"
            role="group"
            aria-label="Published public records mobile view"
          >
            {records.map((record) => (
              <article className="mobile-record" key={record.id}>
                <dl>
                  <dt>ID</dt>
                  <dd>{record.id}</dd>
                  <dt>Title</dt>
                  <dd>
                    <strong>{record.title}</strong>
                  </dd>
                  <dt>Type</dt>
                  <dd>{record.type}</dd>
                  <dt>Date</dt>
                  <dd>{formatPublicDate(record.date)}</dd>
                  <dt>Status</dt>
                  <dd>
                    <StatusText status={record.status} />
                  </dd>
                  <dt>Actions</dt>
                  <dd>
                    <DocumentActions
                      record={{
                        title: record.title,
                        kind: record.type.includes("Report") ? "Report" : "Document",
                        id: record.id,
                        date: record.date,
                        status: record.status,
                        filePath: record.filePath,
                      }}
                    />
                  </dd>
                </dl>
              </article>
            ))}
          </div>
        </>
      ) : (
        <div className="empty-state" role="status">
          <h3>No published records match these filters.</h3>
          <p>Try a different search, type, or year.</p>
        </div>
      )}
    </section>
  );
}
