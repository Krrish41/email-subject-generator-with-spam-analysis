import gradio as gr
from ibm_watson_machine_learning.foundation_models import Model
from ibm_watson_machine_learning import APIClient
import os
import re

# --- Compatibility shim for huggingface_hub >= 1.0 ---
# huggingface_hub v1.0 removed HfFolder, but older Gradio still imports it.
# This shim restores the import so Gradio's oauth.py doesn't crash.
import huggingface_hub
if not hasattr(huggingface_hub, "HfFolder"):
    class _HfFolder:
        @staticmethod
        def get_token():
            return huggingface_hub.get_token()
        @staticmethod
        def save_token(token):
            huggingface_hub.login(token)
    huggingface_hub.HfFolder = _HfFolder

# --- Configuration ---
# Credentials are set as Hugging Face Space Secrets
# (Settings -> Repository Secrets in the HF Space)
API_KEY = os.environ.get("IBM_API_KEY", "")
PROJECT_ID = os.environ.get("IBM_PROJECT_ID", "")
REGION = os.environ.get("IBM_REGION", "us-south")

# --- IBM Watsonx.ai API Client Setup ---
wml_credentials = {
    "apikey": API_KEY,
    "url": f"https://{REGION}.ml.cloud.ibm.com"
}

client = APIClient(wml_credentials)
client.set.default_project(PROJECT_ID)

# --- Model Definition ---
# Defines the language model to be used for subject generation
model = Model(
    model_id="ibm/granite-3-2-8b-instruct",
    params={
        "max_new_tokens": 64,
        "temperature": 0.4,
        "repetition_penalty": 1.1,
        "decoding_method": "greedy",
        "stop_sequences": ["\n"]
    },
    credentials=wml_credentials,
    project_id=PROJECT_ID
)

# --- Spam Checker Functionality ---
SPAM_TRIGGERS = [
    'free', 'winner', 'congratulations', 'click here', 'limited time', 'guarantee',
    '$$$', 'act now', 'urgent', 'no cost', 'risk-free', 'special promotion',
    'amazing', 'deal', 'offer', 'prize', 'winner', 'selected', 'cash bonus',
    'earn money', 'extra income', 'work from home', 'not spam', 'unsubscribe',
    'credit card', 'loan', 'investment', 'viagra', 'pharmacy', 'weight loss'
]

def check_spam_score(email_body):
    """
    Analyzes the email body for spam trigger words and calculates a spam score.

    Args:
        email_body (str): The text content of the email.

    Returns:
        str: A formatted string containing the spam analysis.
    """
    if not email_body:
        return "Spam Score: 0% (Low Risk) - No content to analyze."

    lower_body = email_body.lower()

    found_triggers = [word for word in SPAM_TRIGGERS if re.search(r'\b' + re.escape(word) + r'\b', lower_body)]

    total_words = len(re.findall(r'\w+', lower_body))
    if total_words == 0:
        return "Spam Score: 0% (Low Risk) - No words found."

    spam_word_count = len(found_triggers)
    score = (spam_word_count / total_words) * 100 if total_words > 0 else 0

    if score > 5:
        risk = "High Risk"
    elif score > 2:
        risk = "Medium Risk"
    else:
        risk = "Low Risk"

    report = f"Spam Score: {score:.2f}% ({risk})\n\n"
    if found_triggers:
        report += f"Detected Triggers: {', '.join(list(set(found_triggers)))}"
    else:
        report += "No common spam triggers detected."

    return report

def process_email(email_body):
    """
    Generates a subject line and checks the spam score for the given email body.

    Args:
        email_body (str): The text content of the email.

    Returns:
        tuple: A tuple containing the generated subject line and the spam score report.
    """
    prompt = f"Write a catchy, short, and relevant subject line for the following marketing email. The subject should be professional and avoid spam-like language.\n\nEmail Body:\n{email_body}\n\nSubject:"

    subject_line = "Could not generate subject."
    try:
        response = model.generate(prompt=prompt)
        if response and 'results' in response and response['results']:
            subject_line = response['results'][0]['generated_text'].strip()
    except Exception as e:
        subject_line = f"Error during subject generation: {str(e)}"

    spam_report = check_spam_score(email_body)

    return subject_line, spam_report

with gr.Blocks(theme=gr.themes.Soft()) as demo:
    gr.Markdown(
        """
        # AI Email Subject & Spam Analyzer (IBM Granite)
        Paste your email body below. The AI will generate a compelling, professional subject line and analyze the content for spam characteristics.
        """
    )
    with gr.Row():
        with gr.Column():
            email_input = gr.Textbox(
                lines=10,
                label="Email Body",
                placeholder="Enter the full text of your email here..."
            )
        with gr.Column():
            subject_output = gr.Textbox(
                label="Generated Subject Line",
                interactive=False
            )
            spam_output = gr.Textbox(
                label="Spam Analysis",
                interactive=False
            )

    generate_btn = gr.Button("Generate Subject & Analyze Spam Score", variant="primary")
    generate_btn.click(
        fn=process_email,
        inputs=email_input,
        outputs=[subject_output, spam_output]
    )

demo.launch(server_name="0.0.0.0")
