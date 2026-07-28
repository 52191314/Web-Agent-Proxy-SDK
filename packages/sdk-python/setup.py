from pathlib import Path

from setuptools import find_packages, setup

PACKAGE_DIR = Path(__file__).parent

setup(
    name="web-agent-proxy",
    version="1.1.0",
    description="Python SDK client for Web Agent Proxy",
    long_description=(PACKAGE_DIR / "README.md").read_text(encoding="utf-8"),
    long_description_content_type="text/markdown",
    author="Antigravity",
    packages=find_packages(),
    install_requires=[
        "requests>=2.25.0",
        "cryptography>=3.4.0",
        "pydantic>=2.0.0",
    ],
    extras_require={
        "langchain": ["langchain-core>=0.1.0"],
        "llamaindex": ["llama-index-core>=0.10.0"],
        "autogen": ["pyautogen>=0.2.0"],
        "crewai": ["crewai>=0.1.0"],
        "dev": [
            "langchain-core>=0.1.0",
            "llama-index-core>=0.10.0",
            "pyautogen>=0.2.0",
            "crewai>=0.1.0",
            "pytest",
        ],
    },
    classifiers=[
        "Programming Language :: Python :: 3",
        "License :: OSI Approved :: MIT License",
        "Operating System :: OS Independent",
    ],
    python_requires=">=3.8",
)
