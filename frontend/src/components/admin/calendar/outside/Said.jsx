/** What a step said, or why it stopped, under the part it belongs to. */
import React from 'react';

export default function Said({ said, problem }) {
  return (
    <>
      <p role="status" className="m-0 mt-4 font-medium empty:hidden">
        {said}
      </p>
      {problem && (
        <p role="alert" className="m-0 mt-4 text-bad">
          {problem}
        </p>
      )}
    </>
  );
}
