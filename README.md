# 📬 AI Email Subject & Spam Analyzer (IBM Granite)

🌐 **Live Demo**: [email-subject-generator-with-spam-analysis](https://krrish41.github.io/email-subject-generator-with-spam-analysis/)

Generate compelling, professional email subject lines and instantly analyze your email body for spam characteristics using IBM's Granite foundation model.

## 🚀 Features

-   **AI-Powered Subject Lines:** Generates catchy, relevant, and professional subject lines based on the email content.
-   **Spam Analysis:** Scans the email body for common spam trigger words and calculates a risk score (Low, Medium, High).
-   **Simple Interface:** A clean, two-column Gradio UI for easy input and clear results.

## 🧠 Powered By

-   [IBM watsonx.ai](https://www.ibm.com/products/watsonx-ai)
-   `ibm/granite-3-2-8b-instruct` Foundation Model
-   [Gradio](https://gradio.app/) for UI

## 📦 Installation

> **Requires Python 3.11 or 3.12**

1.  Clone the repo:
    ```bash
    git clone [https://github.com/Krrish41/email-subject-generator.git](https://github.com/Krrish41/email-subject-generator.git)
    cd email-subject-generator
    ```

2.  Install dependencies:
    ```bash
    pip install -r requirements.txt
    ```

3.  Set your IBM WML credentials in `app.py`:
    ```python
    API_KEY = "your-api-key" 
    PROJECT_ID = "your-project-id"
    REGION = "your-region" # e.g., "us-south"
    ```

4.  Run the app:
    ```bash
    python app.py
    ```

    The app will open in your browser, typically at `http://127.0.0.1:7860`.

## 📄 Example

**Input:**
```
Hi Arjun,

We noticed you haven’t stopped by in a while—and we miss you!

A lot has changed since your last visit. New arrivals, upgraded features,
and members-only offers are waiting for you. And just to make it sweeter,
here’s a 20% discount on your next purchase.

Use code WELCOME20 at checkout. But act fast—this offer expires in 72 hours.

Come back and rediscover what you’ve been missing.

See you soon,
The NovaStore Team
```

**Output:**

* **Generated Subject Line:**
    ```
    Don't Miss Out: New Arrivals, Special Offers & a 20% Discount!
    ```

* **Spam Analysis:**
    ```
    Spam Score: 1.45% (Low Risk)

    Detected Triggers: offer
    ```

## 🛡️ Disclaimer

Keep your IBM API Key private. It's recommended to use environment variables instead of hardcoding keys in `app.py` for production or public repositories.

## 🧑‍💻 Author

Krrish Ranjan
