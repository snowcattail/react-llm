import React, { useMemo } from "react";

import { PaperClipOutlined } from "@ant-design/icons";

import "./AttachmentPreview.css";

const formatSize = (size) => {
  if (!size && size !== 0) return "";
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / (1024 * 1024)).toFixed(1)}MB`;
};

const truncate = (text = "", maxLength = 160) => {
  if (!text) return "";
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength)}…`;
};

const AttachmentPreview = ({ attachments = [], maxPreviewLength = 160 }) => {
  const files = useMemo(() => attachments ?? [], [attachments]);

  if (!files.length) return null;

  return (
    <div className="attachment-list">
      {files.map((file) => (
        <div key={file.id || file.name} className="attachment-item">
          <div className="attachment-icon">
            <PaperClipOutlined />
          </div>
          <div className="attachment-content">
            <div className="attachment-title">
              <span className="attachment-name">{file.name}</span>
              <span className="attachment-meta">
                {formatSize(file.size)} · {file.type || "未知类型"}
              </span>
            </div>
            {file.body ? (
              <p className="attachment-preview">
                {truncate(file.body, maxPreviewLength)}
              </p>
            ) : file.note ? (
              <p className="attachment-preview">{file.note}</p>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
};

export default AttachmentPreview;
