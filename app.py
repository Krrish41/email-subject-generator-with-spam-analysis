import gradio as gr
from ibm_watson_machine_learning.foundation_models import Model
from ibm_watson_machine_learning import APIClient
import re

# --- Configuration ---
# Replace with your actual credentials
# It's recommended to use environment variables for sensitive data in production
# Replace <your-api-key> ; <your-project-id> & <your-region>
API_KEY = "<your-api-key>"
PROJECT_ID = "<your-project-id>"
REGION = "<your-region>"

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
    model_id="ibm/granite-3-2-8b-instruct", # Using a more recent model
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
# List of common spam trigger words and phrases. This list can be expanded.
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

    # Normalize text to lowercase for case-insensitive matching
    lower_body = email_body.lower()
    
    # Find all occurrences of spam trigger words
    found_triggers = [word for word in SPAM_TRIGGERS if re.search(r'\b' + re.escape(word) + r'\b', lower_body)]
    
    # Count total words in the email
    total_words = len(re.findall(r'\w+', lower_body))
    if total_words == 0:
        return "Spam Score: 0% (Low Risk) - No words found."

    # Calculate spam score based on the density of trigger words
    spam_word_count = len(found_triggers)
    score = (spam_word_count / total_words) * 100 if total_words > 0 else 0
    
    # Determine risk level based on the score
    if score > 5:
        risk = "High Risk"
    elif score > 2:
        risk = "Medium Risk"
    else:
        risk = "Low Risk"
        
    # Create a detailed report
    report = f"Spam Score: {score:.2f}% ({risk})\n\n"
    if found_triggers:
        report += f"Detected Triggers: {', '.join(list(set(found_triggers)))}"
    else:
        report += "No common spam triggers detected."
        
    return report

# --- Core Application Logic ---
def process_email(email_body):
    """
    Generates a subject line and checks the spam score for the given email body.
    
    Args:
        email_body (str): The text content of the email.
        
    Returns:
        tuple: A tuple containing the generated subject line and the spam score report.
    """
    # 1. Generate Subject Line
    prompt = f"Write a catchy, short, and relevant subject line for the following marketing email. The subject should be professional and avoid spam-like language.\n\nEmail Body:\n{email_body}\n\nSubject:"
    
    subject_line = "Could not generate subject." # Default message
    try:
        response = model.generate(prompt=prompt)
        if response and 'results' in response and response['results']:
            subject_line = response['results'][0]['generated_text'].strip()
    except Exception as e:
        subject_line = f"Error during subject generation: {str(e)}"

    # 2. Check Spam Score
    spam_report = check_spam_score(email_body)
    
    return subject_line, spam_report

# --- Gradio Interface ---
# Creates the web interface for the application
with gr.Blocks(theme=gr.themes.Soft()) as demo:
    gr.Markdown(
        """
        # 📬 AI Email Subject & Spam Analyzer (IBM Granite)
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

# Launch the Gradio app
demo.launch()
