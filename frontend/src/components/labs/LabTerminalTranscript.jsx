import React from 'react';

/**
 * A sample lab terminal session (init, validate, syntax check), written by
 * hand with commands the labs really run and the lines those tools print, and
 * not the output of a running lab; each place that shows it labels it
 * "Example output". Shown on the
 * lab pre-flight card and the home page's workbench showcase. Each place
 * passes its own text sizes and colours.
 *
 * @param {object} props
 * @param {string} props.className     Classes for the list of lines.
 * @param {string} props.noteClassName Classes for the grey "✓ ..." output.
 * @param {string} props.passClassName Classes for the green "PASS" output.
 */
export default function LabTerminalTranscript({ className, noteClassName, passClassName }) {
  return (
    <div className={className}>
      <div>
        <span className="text-emerald-400">$ </span>
        <span className="text-slate-100">
          terraform init -backend=false &amp;&amp; terraform validate
        </span>
      </div>
      <div className={noteClassName}>
        Terraform has been successfully initialized!
        <br />
        Success! The configuration is valid.
      </div>
      <div>
        <span className="text-emerald-400">$ </span>
        <span className="text-slate-100">ansible-playbook --syntax-check site.yml</span>
      </div>
      <div className={passClassName}>playbook: site.yml</div>
    </div>
  );
}
