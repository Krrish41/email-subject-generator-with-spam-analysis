# AI Email Subject Generator & Spam Analyzer

Generate catchy email subject lines and check for spam risk using IBM Granite model via watsonx.ai.

## Features

- **Subject Line Generation**: Creates multiple compelling email subject lines based on your input
- **Spam Analysis**: Evaluates generated subjects for spam trigger words and deliverability risk
- **AI-Powered**: Uses IBM Granite foundation model via watsonx.ai for high-quality generation
- **Real-time Feedback**: Instant results with spam score and suggestions

## Setup

This application requires IBM Watson Machine Learning credentials.

### Credentials

Set these as environment variables or Hugging Face Space Secrets (Settings → Repository Secrets):

- `IBM_API_KEY` — your IBM watsonx.ai API key
- `IBM_PROJECT_ID` — your IBM project ID
- `IBM_REGION` — your IBM Cloud region (default: `us-south`)

### Local Development

1. Clone the repository:
   ```bash
   git clone https://github.com/Krrish41/email-subject-generator-with-spam-analysis.git
   cd email-subject-generator-with-spam-analysis
   ```

2. Create a `.env` file with your credentials:
   ```env
   IBM_API_KEY=your_api_key
   IBM_PROJECT_ID=your_project_id
   IBM_REGION=us-south
   ```

3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

4. Run the application:
   ```bash
   python app.py
   ```

## Deployment

### Hugging Face Spaces (Docker)

This project is configured for Hugging Face Spaces with Docker SDK.

1. Push to a new Space on Hugging Face
2. Add the three secrets in Space Settings → Repository Secrets
3. The Space will build and deploy automatically

### Docker

```bash
docker build -t email-subject-generator .
docker run -p 7860:7860 \
  -e IBM_API_KEY=$IBM_API_KEY \
  -e IBM_PROJECT_ID=$IBM_PROJECT_ID \
  -e IBM_REGION=$IBM_REGION \
  email-subject-generator
```

## Project Structure

```
email-subject-generator-with-spam-analysis/
├── app.py                 # Main Gradio application
├── requirements.txt       # Python dependencies
├── Dockerfile             # Docker configuration
├── .gitignore             # Git ignore rules
└── README.md              # This file
```

## How It Works

1. User enters email topic, target audience, and tone
2. IBM Granite model generates 5–10 subject line variations
3. Each subject is analyzed for:
   - Spam trigger words (FREE, URGENT, ACT NOW, etc.)
   - Length optimization (40–60 characters ideal)
   - Personalization tokens
   - Emotional hooks
4. Results displayed with spam risk score (Low/Medium/High)

## License

This project is open source and available under the MIT License.