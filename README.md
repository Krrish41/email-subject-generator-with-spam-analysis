---
title: Email Subject Generator with Spam Analysis
sdk: gradio
sdk_version: "5.7.1"
---

# AI Email Subject Generator & Spam Analyzer

Generate catchy email subject lines and check for spam risk using IBM Granite model via watsonx.ai.

## Setup

This Space uses Gradio 5.7.1+ and requires IBM Watson Machine Learning credentials.

### Credentials

Set these as Hugging Face Space Secrets (Settings → Repository Secrets):

- `IBM_API_KEY` — your IBM watsonx.ai API key
- `IBM_PROJECT_ID` — your IBM project ID
- `IBM_REGION` — your IBM Cloud region (default: `us-south`)

## Local Development

```bash
pip install -r requirements.txt
python app.py
```
