import { useState } from "preact/hooks";
import { generateTicket } from "./functions/algorithm";
import euroJackpotData from "../eurojackpot_data.json";

export const App = () => {
  const [data, setData] = useState(() => generateTicket(euroJackpotData));
  const [generation, setGeneration] = useState(0);

  const { numbers, starNumbers, rationale, disclaimer, closing } = data;

  const fetchNumbers = () => {
    setData(generateTicket(euroJackpotData));
    setGeneration((value) => value + 1);
  };

  const formatNumber = (value: number) => value.toString().padStart(2, "0");

  return (
    <main className="app">
      <section
        className="ticket"
        aria-live="polite"
        aria-atomic="true"
        aria-label="Suggested numbers"
      >
        <h1 className="visually-hidden">EuroJackpot number suggestion</h1>

        <div className="ticket__rows" key={generation}>
          <div className="numbers-group">
            <h2>Main · 1 to 50</h2>
            <ol className="balls balls--main">
              {numbers.map((number, index) => (
                <li key={`main-${generation}-${index}-${number}`}>
                  <span className="visually-hidden">Main number </span>
                  {formatNumber(number)}
                </li>
              ))}
            </ol>
          </div>

          <div className="numbers-group">
            <h2>Euro · 1 to 12</h2>
            <ol className="balls balls--euro">
              {starNumbers.map((number, index) => (
                <li key={`euro-${generation}-${index}-${number}`}>
                  <span className="visually-hidden">Euro number </span>
                  {formatNumber(number)}
                </li>
              ))}
            </ol>
          </div>
        </div>

        <button type="button" className="generate" onClick={fetchNumbers}>
          New numbers
        </button>

        <div className="note">
          <h2>How these were picked</h2>
          <p>{rationale}</p>
        </div>

        <details className="disclaimer">
          <summary>For fun only · 1 in 139,838,160 odds</summary>
          <div className="disclaimer__body">
            <p>{disclaimer}</p>
            <p>{closing}</p>
          </div>
        </details>
      </section>
    </main>
  );
};
