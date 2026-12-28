<?php

declare(strict_types=1);

namespace Drupal\cms_pages\Plugin\Field\FieldType;

use Drupal\canvas\Plugin\Validation\Constraint\UriSchemeConstraint;
use Drupal\canvas\Plugin\Validation\Constraint\UriTargetMediaTypeConstraint;
use Drupal\cms_pages\ArticleCardImageList;
use Drupal\Core\Field\Attribute\FieldType;
use Drupal\Core\Field\FieldItemBase;
use Drupal\Core\Field\FieldStorageDefinitionInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\Core\TypedData\DataDefinition;

/**
 * The image shape Canvas can select from a referenced media translation.
 */
#[FieldType(
  id: 'article_card_image',
  label: new TranslatableMarkup('Article card image'),
  no_ui: TRUE,
  list_class: ArticleCardImageList::class,
)]
final class ArticleCardImage extends FieldItemBase {

  /**
   * {@inheritdoc}
   */
  public static function propertyDefinitions(FieldStorageDefinitionInterface $field_definition): array {
    return [
      'src' => DataDefinition::create('uri')->setLabel(t('Image URL'))
        ->addConstraint(UriSchemeConstraint::PLUGIN_ID, ['allowedSchemes' => ['http', 'https']])
        ->addConstraint(UriTargetMediaTypeConstraint::PLUGIN_ID, ['mimeType' => 'image/*']),
      'alt' => DataDefinition::create('string')->setLabel(t('Alternative text')),
      'width' => DataDefinition::create('integer')->setLabel(t('Width')),
      'height' => DataDefinition::create('integer')->setLabel(t('Height')),
    ];
  }

  /**
   * {@inheritdoc}
   */
  public static function mainPropertyName(): string {
    return 'src';
  }

  /**
   * {@inheritdoc}
   */
  public static function schema(FieldStorageDefinitionInterface $field_definition): array {
    return [];
  }

}
