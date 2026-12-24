"""What the OCR model writes becomes readable Markdown. Needs the packages of requirements.txt."""

import pytest

pytest.importorskip("marker")
from marker.renderers.markdown import MarkdownRenderer

from marker_backend.tidy import NEEDS_TIDYING, tidy


@pytest.fixture
def markdown():
    renderer = MarkdownRenderer()
    return lambda html: renderer.md_cls.convert(
        tidy(html) if NEEDS_TIDYING.search(html) else html
    ).strip("\n")


@pytest.mark.parametrize(
    "html, expected",
    [
        ("<ul><li>• One</li><li>• <b>Two</b></li></ul>", "- One\n- **Two**"),
        (
            "<ul><li>• One<ul><li>◦ In</li><li>◦ Side</li></ul></li><li>• Two</li></ul>",
            "- One\n  - In\n  - Side\n- Two",
        ),
        ("<ul><li>- One</li><li>Two</li></ul>", "- One\n- Two"),
        (
            "<ul><li>-5 degrees</li><li>-3 degrees</li></ul>",
            "- -5 degrees\n- -3 degrees",
        ),
        ("<ul><li>○ A. Cell</li><li>● B. Gene</li></ul>", "- ○ A. Cell\n- ● B. Gene"),
        ("<ol><li>1. One</li><li>2. Two</li></ol>", "1. One\n2. Two"),
        ("<ul><li>4) Four</li><li>5) Five</li></ul>", "4. Four\n5. Five"),
        ("<ol><li>One</li><li>Two</li></ol>", "1. One\n2. Two"),
        ("<ol><li>a. One</li><li>b. Two</li></ol>", "- a. One\n- b. Two"),
        ("<ul><li>1. One</li><li>7. Seven</li></ul>", "- 1. One\n- 7. Seven"),
        ("<ol><li>2020. A year</li></ol>", "1. 2020. A year"),
        ("<ul><li><math>x</math> • y</li></ul>", "- $x$ • y"),
    ],
)
def test_list_has_one_sign_per_item(markdown, html, expected):
    assert markdown(html).replace("\n\n", "\n").rstrip() == expected.rstrip()


def test_checkboxes_are_kept(markdown):
    html = (
        '<p><input type="checkbox" checked/> Yes</p><p><input type="checkbox"/>No</p>'
    )
    assert markdown(html).split("\n\n") == ["☒ Yes", "☐ No"]


@pytest.mark.parametrize(
    "html, expected",
    [
        ("<p>For <math>x</math>, <math>y</math>.</p>", "For $x$, $y$."),
        ("<p>(<math>x</math>)</p>", "($x$)"),
        ("<p>the<math>n</math>th</p>", "the $n$ th"),
        ("<p><math>x</math><math>y</math></p>", "$x$ $y$"),
        ("<p><b>all</b><math>x</math></p>", "**all** $x$"),
        ("<p>a<br/><math>x</math></p>", "a  \n$x$"),
    ],
)
def test_formula_has_only_the_spaces_it_needs(markdown, html, expected):
    assert markdown(html).replace("$  $", "$ $") == expected


def test_algorithm_with_formulas_is_not_a_code_block(markdown):
    html = "<pre>for <math>v</math> in V\n  if <math>v</math> then\n3   stop</pre>"
    result = markdown(html)
    assert "```" not in result
    assert result.split("  \n") == [
        "for $v$ in V",
        "\u00a0\u00a0if $v$ then",
        "3\u00a0\u00a0\u00a0stop",
    ]


def test_code_stays_a_code_block(markdown):
    assert markdown("<pre>if x:\n    y = 1</pre>") == "```\nif x:\n    y = 1\n```"


def test_table_cells(markdown):
    html = (
        "<table><tr><th><b>Name</b></th></tr>"
        "<tr><td><b><math>x</math></b> <i>one</i></td></tr></table>"
    )
    lines = markdown(html).strip().split("\n")
    assert [line.strip("| ") for line in lines[::2]] == ["Name", "$x$ <i>one</i>"]
