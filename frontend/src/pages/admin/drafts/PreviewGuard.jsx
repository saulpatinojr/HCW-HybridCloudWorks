/**
 * A block typed by hand can hold something the page cannot draw (a list with
 * an empty entry, say). Without this the whole Drafts page would be replaced
 * by an error, unsaved text included, and the draft could never be repaired.
 * With it only the preview is replaced, and it draws again on the next edit.
 */
import React from 'react';

export default class PreviewGuard extends React.Component {
  state = { failed: false, body: this.props.body };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps({ body }, state) {
    return body === state.body ? null : { failed: false, body };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p role="alert" className="last:mb-0 text-sm text-warn">
        The preview cannot be drawn. One of the blocks in the article is not written correctly.
        Correct its text, or delete the block, and the preview comes back. Your text is safe.
      </p>
    );
  }
}
